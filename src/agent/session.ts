import { resolve } from "node:path";
import { statIfExists } from "../utils/fs.js";
import { DEFAULT_CONFIG_FILENAME } from "../constants/index.js";
import { toErrorInfo } from "../errors/index.js";
import { CancellationToken } from "../cli/utils/cancellation.js";
import type { CliContext } from "../cli/context.js";
import { scanProject } from "../scanner/index.js";
import { DEFAULT_SCANNER_CONFIG } from "../scanner/orchestrator.js";
import type { ProjectIntelligence, ScanProgress } from "../scanner/types/index.js";
import { commandUsage, commands, routeIntent, type AgentMode } from "./commands.js";
import { intelligenceReport, report, safeText, type Report } from "./intelligence.js";
import { diagnoseWorkspace, type DiagnosticReport } from "../diagnostics/index.js";
import {
  diagnosticFilters,
  diagnosticRulesReport,
  diagnosticStatusReport,
  explainFinding,
  findingsReport,
} from "./diagnostics.js";

export const MAX_INPUT = 16_384;
export const MAX_MESSAGES = 100;
export const MAX_INPUT_HISTORY = 40;

export type OperationType = "scan" | "workspace" | "config" | "diagnose";

export interface ToolDetails {
  type: OperationType;
  workspace: string;
  started: number;
  durationMs?: number;
  progress?: ScanProgress;
  error?: string;
}

type MessageContent =
  | { kind: "user" | "agent" | "system" | "warning" | "error"; text: string }
  | { kind: "report"; report: Report; operationId?: number }
  | {
      kind: "tool";
      operationId: number;
      status: OperationStatus;
      text: string;
      details?: ToolDetails;
    };

export type Message = MessageContent & { id: number };
type OperationStatus = "running" | "complete" | "partial" | "cancelled" | "failed";
type Operation = {
  id: number;
  type: OperationType;
  started: number;
  workspace: string;
  progress?: ScanProgress;
  token: CancellationToken;
};
export type Overlay = "workspace" | "mode" | "exit" | undefined;

type SessionContext = Pick<CliContext, "workspace" | "config" | "changeWorkspace" | "version">;

export class AgentSession {
  private nextId = 0;
  private readonly conversation: Message[] = [];
  private readonly inputs: string[] = [];
  private cached: { data: ProjectIntelligence; operationId: number; workspace: string } | undefined;
  private pending: Operation | undefined;
  private diagnostics: DiagnosticReport | undefined;
  private workingMode: AgentMode = "local";
  private closed = false;

  constructor(
    private readonly context: SessionContext,
    private readonly changed: () => void,
    private readonly scan = scanProject,
  ) {}

  get messages(): readonly Message[] {
    return this.conversation;
  }
  get inputHistory(): readonly string[] {
    return this.inputs;
  }
  get workspace(): string {
    return this.context.config.projectPath;
  }
  get version(): string {
    return this.context.version;
  }
  get mode(): AgentMode {
    return this.workingMode;
  }
  get active(): Readonly<Operation> | undefined {
    return this.pending;
  }

  setMode(mode: AgentMode): boolean {
    if (this.pending || this.closed) return false;
    this.workingMode = mode;
    // The startup mode selection opens an empty session. Only announce a mode
    // change once there is an existing conversation to preserve continuity in.
    if (this.conversation.length) {
      this.append({
        kind: "system",
        text:
          mode === "local"
            ? "Detection & Basic Fix · local rule engine"
            : "Advanced AI Agent · provider execution is planned. Local commands are available.",
      });
    }
    return true;
  }

  /** Clears the visible conversation without emitting a user message. */
  resetConversation(): void {
    if (this.closed) return;
    this.conversation.length = 0;
    this.changed();
  }

  cancel(): boolean {
    if (!this.pending) return false;
    if (this.pending.type === "scan" || this.pending.type === "diagnose") {
      this.pending.token.cancel();
      this.changed();
    }
    return true;
  }

  close(): void {
    this.closed = true;
    this.pending?.token.cancel();
  }

  async submit(input: string): Promise<Overlay> {
    const trimmed = input.trim().slice(0, MAX_INPUT);
    if (!trimmed || this.closed) return;
    if (this.pending) {
      this.append({
        kind: "warning",
        text: "An operation is active. Wait for it to finish or press Ctrl+C to cancel the scan.",
      });
      return;
    }
    const action = routeIntent(trimmed);
    // Unknown text and arbitrary credentials should never become replayable session history.
    const visible = typeof action === "string" ? "Unsupported request" : safeText(trimmed);
    if (typeof action !== "string") this.inputs.push(visible);
    if (this.inputs.length > MAX_INPUT_HISTORY) this.inputs.shift();
    this.append({ kind: "user", text: visible });
    if (typeof action === "string") {
      this.append({
        kind: "agent",
        text: this.mode === "ai" ? `AI provider execution is planned. ${action}` : action,
      });
      return;
    }
    const { name, argument } = action;
    switch (name) {
      case "exit":
        return "exit";
      case "clear":
        this.conversation.length = 0;
        this.changed();
        return;
      case "mode":
        if (!argument) return "mode";
        this.setMode(argument === "ai" ? "ai" : "local");
        return;
      case "workspace":
        if (!argument) return "workspace";
        await this.changeWorkspace(argument);
        return;
      case "scan":
        await this.runScan();
        return;
      case "diagnose":
      case "issues":
      case "critical":
      case "warnings": {
        const filters = diagnosticFilters(argument);
        if (!filters) {
          this.append({
            kind: "agent",
            text: "Use --app, --category, --severity, --rule or --scope with a value.",
          });
          return;
        }
        if (name === "critical") filters.severity = "critical";
        if (name === "warnings") filters.severity = "warning";
        if (name !== "diagnose" && this.diagnostics) {
          this.append({ kind: "report", report: findingsReport(this.diagnostics, filters) });
          return;
        }
        await this.runOperation("diagnose", async (operation) => {
          const result = await diagnoseWorkspace(this.context.config, {
            ...(name === "diagnose" ? filters : {}),
            signal: operation.token.abortSignal,
            progress: (event) => {
              operation.progress = {
                phase: event.phase === "scan" ? "discovery" : "detecting",
                detectorsCompleted: event.completed,
                detectorsTotal: event.total,
                filesProcessed: 0,
                totalFiles: 0,
                elapsedMs: Date.now() - operation.started,
              };
              this.changed();
            },
          });
          operation.token.throwIfCancelled();
          if (result.status === "failed") throw new Error("Diagnostic execution failed.");
          this.diagnostics = result;
          this.append({
            kind: "report",
            report: findingsReport(result, name === "diagnose" ? {} : filters),
            operationId: operation.id,
          });
          return result.status === "complete" ? "complete" : "partial";
        });
        return;
      }
      case "rules":
        this.append({ kind: "report", report: diagnosticRulesReport(argument) });
        return;
      case "diagnostic-status":
        if (this.diagnostics)
          this.append({ kind: "report", report: diagnosticStatusReport(this.diagnostics) });
        else this.append({ kind: "agent", text: "Run /diagnose first." });
        return;
      case "explain":
      case "recommend": {
        const result = this.diagnostics
          ? explainFinding(this.diagnostics, argument || "first", name === "recommend")
          : "Run /diagnose first.";
        if (typeof result === "string") this.append({ kind: "agent", text: result });
        else this.append({ kind: "report", report: result });
        return;
      }
      case "config":
        await this.runOperation("config", async () => {
          if (argument) await this.context.changeWorkspace(this.workspace);
          const config = this.context.config;
          const file = await statIfExists(resolve(this.workspace, DEFAULT_CONFIG_FILENAME));
          const { maxFiles, maxDirectoryDepth, maxTotalBytesRead, maxFileSize, scanTimeoutMs } =
            DEFAULT_SCANNER_CONFIG;
          this.append({
            kind: "report",
            report: report(argument ? "Configuration validated" : "Configuration", [
              {
                label: "Effective configuration · read-only",
                rows: [
                  this.workspace,
                  file ? DEFAULT_CONFIG_FILENAME : "Built-in defaults",
                  `Logging: ${config.logging.level} · Color: ${config.logging.color ? "enabled" : "disabled"}`,
                ],
              },
              {
                label: "Scanner limits",
                rows: [
                  `${maxFiles} files · depth ${maxDirectoryDepth} · ${scanTimeoutMs} ms`,
                  `${maxFileSize} bytes per file · ${maxTotalBytesRead} bytes total`,
                  "Environment discovery: names only",
                ],
              },
              {
                label: "Permissions",
                rows: Object.entries(config.permissions).map(
                  ([key, value]) => `${key}: ${value ? "allowed by config" : "denied"}`,
                ),
              },
              {
                label: "Capabilities",
                rows: ["Local scanner available", "AI provider execution planned"],
              },
            ]),
          });
          if (argument) {
            this.cached = undefined;
            this.diagnostics = undefined;
          }
        });
        return;
      case "status":
        this.append({
          kind: "agent",
          text: `${this.workspace}\n${this.mode === "local" ? "Local rule engine" : "Advanced AI · provider execution planned"}\n${this.cached ? `Previous scan: ${this.cached.data.scan.completionStatus}, ${this.cached.data.scan.scannedAt}` : "No cached scan"}`,
        });
        return;
      case "help":
        this.append({
          kind: "report",
          report: report("Deplix commands", [
            {
              label: "Requests",
              rows: [
                "Scan my project",
                "Show backend dependencies",
                "Inspect Docker configuration",
              ],
            },
            {
              label: "Commands",
              rows: commands.map(
                (command) =>
                  `${commandUsage(command)}  ${command.description}${"phase" in command ? ` (Phase ${command.phase})` : ""}`,
              ),
            },
            {
              label: "Keys",
              rows: [
                "Ctrl+P commands · Ctrl+T mode · Ctrl+C cancel or exit",
                "Ctrl+J or Alt+Enter newline · Tab complete · PgUp/PgDn scroll · Esc close",
              ],
            },
          ]),
        });
        return;
      case "project":
      case "apps":
      case "frameworks":
      case "dependencies":
      case "env":
      case "docker":
      case "infrastructure":
      case "database":
      case "runtime": {
        const cached = this.cached;
        if (!cached || cached.workspace !== this.workspace) {
          this.append({ kind: "agent", text: "Run /scan to inspect this workspace first." });
          return;
        }
        const result = intelligenceReport(cached.data, name, argument);
        if (typeof result === "string") this.append({ kind: "agent", text: result });
        else
          this.append({
            kind: "report",
            operationId: cached.operationId,
            report: report(result.title, [
              {
                label: "Previous scan",
                rows: [
                  `${cached.data.scan.completionStatus} · ${cached.data.scan.scannedAt} · ${cached.workspace}`,
                ],
              },
              ...result.sections,
            ]),
          });
        return;
      }
    }
  }

  async changeWorkspace(path: string): Promise<boolean> {
    if (this.pending || this.closed || !path.trim()) return false;
    return this.runOperation("workspace", async () => {
      await this.context.changeWorkspace(resolve(this.workspace, path.trim()));
      this.cached = undefined;
      this.diagnostics = undefined;
      this.append({
        kind: "system",
        text: `Workspace changed to ${this.workspace}. Run /scan for fresh intelligence.`,
      });
    });
  }

  private async runScan(): Promise<void> {
    await this.runOperation("scan", async (operation) => {
      const data = await this.scan({
        projectRoot: operation.workspace,
        cancellationToken: operation.token,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          ignoredDirectories: this.context.config.ignoredDirectories,
          ignoredFiles: this.context.config.ignoredFiles,
        },
        progressCallback: (progress) => {
          if (this.closed || operation.token.isCancellationRequested) return;
          operation.progress = progress;
          this.changed();
        },
      });
      operation.token.throwIfCancelled();
      if (data.scan.completionStatus === "failed")
        throw new Error("Scanner returned a failed result.");
      this.cached = { data, operationId: operation.id, workspace: operation.workspace };
      const result = intelligenceReport(data, "project");
      if (typeof result !== "string")
        this.append({ kind: "report", operationId: operation.id, report: result });
      return data.scan.partialResults ? "partial" : "complete";
    });
  }

  private async runOperation(
    type: Operation["type"],
    run: (operation: Operation) => Promise<"partial" | "complete" | void>,
  ): Promise<boolean> {
    const operation: Operation = {
      id: ++this.nextId,
      type,
      workspace: this.workspace,
      started: Date.now(),
      token: new CancellationToken(),
    };
    this.pending = operation;
    this.append({
      kind: "tool",
      operationId: operation.id,
      status: "running",
      text: `${type} · ${operation.workspace}`,
      details: {
        type,
        workspace: operation.workspace,
        started: operation.started,
      },
    });
    try {
      const status = (await run(operation)) ?? "complete";
      const finished = Date.now();
      this.updateTool(operation.id, status, {
        durationMs: finished - operation.started,
        ...(operation.progress ? { progress: operation.progress } : {}),
      });
      return true;
    } catch (error) {
      const status = operation.token.isCancellationRequested ? "cancelled" : "failed";
      this.updateTool(
        operation.id,
        status,
        {
          durationMs: Date.now() - operation.started,
          ...(operation.progress ? { progress: operation.progress } : {}),
          ...(status === "failed" ? { error: toErrorInfo(error).message } : {}),
        },
        status === "cancelled" ? `${type} cancelled.` : undefined,
      );
      return false;
    } finally {
      this.pending = undefined;
      if (!this.closed) this.changed();
    }
  }

  private updateTool(
    operationId: number,
    status: OperationStatus,
    details: Partial<ToolDetails>,
    text?: string,
  ): void {
    const message = this.conversation.find(
      (entry) => entry.kind === "tool" && entry.operationId === operationId,
    );
    if (!message || message.kind !== "tool") return;
    message.status = status;
    if (text) message.text = safeText(text).slice(0, MAX_INPUT);
    else if (status !== "cancelled") {
      message.text = `${message.details?.type ?? "operation"} · ${status} · ${details.durationMs ?? 0} ms`;
    }
    message.details = { ...message.details, ...details } as ToolDetails;
    this.changed();
  }

  private append(content: MessageContent): Message {
    const safe =
      "text" in content
        ? { ...content, text: safeText(content.text).slice(0, MAX_INPUT) }
        : content;
    const message = { ...safe, id: ++this.nextId } as Message;
    this.conversation.push(message);
    if (this.conversation.length > MAX_MESSAGES) this.conversation.shift();
    this.changed();
    return message;
  }
}
