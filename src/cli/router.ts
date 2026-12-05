import { type Command } from "commander";
import type { CliContext } from "./context.js";
import type { JsonResponse } from "./output/json.js";
import type { ProjectIntelligence } from "../scanner/types/index.js";
import { scanProject } from "../scanner/index.js";
import {
  createJsonResponse,
  createNotImplementedResponse,
  outputJsonResponse,
} from "./output/json.js";
import { CancellationToken } from "./utils/cancellation.js";
import { DEFAULT_MAX_TOTAL_BYTES_READ } from "../constants/index.js";
import { renderScanResults } from "./output/scanner.js";
import {
  diagnoseWorkspace,
  listDiagnosticRules,
  type DiagnosticReport,
  type DiagnosticRuleInfo,
} from "../diagnostics/index.js";
import { diagnosticRulesReport, findingsReport } from "../agent/diagnostics.js";
import { loadConfig } from "../config/index.js";
import { InvalidInputError } from "../errors/index.js";

/** Command handler function type. */
export type CommandHandler = (
  context: CliContext,
  options: Record<string, unknown>,
) => Promise<JsonResponse<unknown> | void>;

/** Human-readable render function type. */
export type CommandRenderer = (context: CliContext, data: unknown) => Promise<void>;

/** Command definition. */
export interface CommandDefinition {
  /** Command name. */
  name: string;
  /** Command description. */
  description: string;
  /** Command options. */
  options?: Array<{
    flags: string;
    description: string;
    defaultValue?: string | boolean | string[];
  }>;
  /** Subcommands. */
  subcommands?: CommandDefinition[];
  /** Whether this command is implemented. */
  implemented?: boolean;
  /** Planned phase for unimplemented commands. */
  plannedPhase?: string;
  /** Handler function. */
  handler?: CommandHandler;
  /** Human-readable renderer. */
  renderer?: CommandRenderer;
}

/** Creates a command from a definition. */
export function createCommand(
  def: CommandDefinition,
  parent: Command,
  context: CliContext,
): Command {
  const cmd = parent
    .command(def.name)
    .description(def.description)
    .showHelpAfterError()
    .exitOverride();

  if (def.options) {
    for (const opt of def.options) {
      if (opt.defaultValue !== undefined) {
        cmd.option(opt.flags, opt.description, opt.defaultValue);
      } else {
        cmd.option(opt.flags, opt.description);
      }
    }
  }

  if (def.subcommands) {
    for (const sub of def.subcommands) {
      createCommand(sub, cmd, context);
    }
  }

  const handler = def.handler ?? createDefaultHandler(def);
  const renderer = def.renderer ?? (!def.implemented ? renderNotImplemented : undefined);
  cmd.action(async (options: Record<string, unknown>) => {
    try {
      const result = await handler(context, options);
      if (context.interactionMode === "json" && result) {
        outputJsonResponse(result);
      } else if (context.interactionMode !== "json" && renderer && result) {
        await renderer(context, result.data);
      }
    } catch (error) {
      if (context.interactionMode === "json") {
        const errorResponse = createErrorResponse(def.name, error);
        outputJsonResponse(errorResponse);
      }
      throw error;
    }
  });

  return cmd;
}
function createDefaultHandler(def: CommandDefinition): CommandHandler {
  return async (_context, _options) => {
    if (!def.implemented) {
      const feature = def.plannedPhase ? `${def.name} (planned for ${def.plannedPhase})` : def.name;
      return createNotImplementedResponse(def.name, feature, def.plannedPhase);
    }
    return;
  };
}

async function renderNotImplemented(context: CliContext, data: unknown): Promise<void> {
  const { output } = context;
  const d = data as { feature: string; plannedPhase?: string };
  output.notImplemented(d.feature, d.plannedPhase);
}

export function createErrorResponse(command: string, error: unknown): JsonResponse<never> {
  if (error instanceof Error) {
    const code = (error as Error & { code?: string }).code;
    if (error.name === "CancellationError" || code === "ERR_CANCELLED") {
      return {
        schemaVersion: 1,
        command,
        success: false,
        error: { code: "CANCELLED", message: "Operation cancelled" },
      };
    }
    return {
      schemaVersion: 1,
      command,
      success: false,
      error: { code: "ERROR", message: error.message },
    };
  }
  return {
    schemaVersion: 1,
    command,
    success: false,
    error: { code: "UNKNOWN", message: String(error) },
  };
}

/** Feature availability metadata - centralized to avoid duplication. */
export const FEATURE_AVAILABILITY: Record<string, { implemented: boolean; plannedPhase: string }> =
  {
    scan: { implemented: true, plannedPhase: "Phase 3" },
    basicFix: { implemented: false, plannedPhase: "Phase 5" },
    diagnostics: { implemented: true, plannedPhase: "Phase 4" },
    aiFix: { implemented: false, plannedPhase: "Phase 9–10" },
    verify: { implemented: false, plannedPhase: "Phase 6" },
    rollback: { implemented: false, plannedPhase: "Phase 6" },
    infrastructureIntel: { implemented: false, plannedPhase: "Phase 7" },
    environmentComparison: { implemented: false, plannedPhase: "Phase 8" },
    aiIntegration: { implemented: false, plannedPhase: "Phase 9–10" },
    securityHardening: { implemented: false, plannedPhase: "Phase 11" },
    reporting: { implemented: false, plannedPhase: "Phase 12" },
    cicdIntegration: { implemented: false, plannedPhase: "Phase 13" },
  };

/** Builds the complete command hierarchy. */
export function buildCommands(program: Command, context: CliContext): void {
  const commands: CommandDefinition[] = [
    {
      name: "diagnose",
      description: "Run read-only deployment diagnostics",
      implemented: true,
      options: ["workspace", "app", "category", "severity", "rule", "scope"].map((name) => ({
        flags: `--${name} <value>`,
        description: `Diagnostic ${name} selector`,
      })),
      handler: async (context, options) => {
        const strings = Object.fromEntries(
          Object.entries(options).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        );
        let config;
        try {
          config = await loadConfig({ projectPath: strings["workspace"] ?? context.workspace });
        } catch {
          throw new InvalidInputError("Unable to load diagnostic workspace configuration.");
        }
        return createJsonResponse(
          "diagnose",
          await diagnoseWorkspace(config, {
            ...strings,
            signal: context.cancellationToken.abortSignal,
          }),
        );
      },
      renderer: async (context, data) => {
        const result = findingsReport(data as DiagnosticReport);
        context.output.heading(result.title);
        for (const section of result.sections) {
          context.output.subHeading(section.label);
          context.output.bulletList([...section.rows]);
        }
      },
    },
    {
      name: "rules",
      description: "List deployment diagnostic rules",
      implemented: true,
      options: [{ flags: "--category <value>", description: "Filter by diagnostic category" }],
      handler: async (_context, options) => {
        return createJsonResponse(
          "rules",
          listDiagnosticRules(
            typeof options["category"] === "string" ? options["category"] : undefined,
          ),
        );
      },
      renderer: async (context, data) => {
        const rows = data as DiagnosticRuleInfo[];
        context.output.heading(diagnosticRulesReport().title);
        context.output.bulletList(
          rows.map((rule) => `${rule.id} · ${rule.category} · ${rule.title}`),
        );
      },
    },
    {
      name: "scan",
      description: "Scan project for deployment intelligence",
      implemented: true,
      handler: handleScanCommand,
      renderer: renderScan,
      options: [
        {
          flags: "--workspace <workspace>",
          description: "Path to project workspace (default: current directory)",
        },
        {
          flags: "--json",
          description: "Output as JSON",
        },
        {
          flags: "--non-interactive",
          description: "Run in non-interactive mode",
        },
      ],
    },
    {
      name: "fix",
      description: "Apply fixes to deployment issues",
      options: [
        { flags: "--basic", description: "Run basic (rule-based) fixes" },
        { flags: "--ai", description: "Run AI-assisted fixes" },
      ],
      implemented: false,
      plannedPhase: "Phase 5 (basic) / Phase 9–10 (AI)",
    },
    {
      name: "info",
      description: "Show project information",
      implemented: true,
      handler: handleInfoCommand,
      renderer: renderInfo,
    },
    {
      name: "config",
      description: "Configuration management",
      subcommands: [
        {
          name: "show",
          description: "Show effective configuration",
          implemented: true,
          handler: handleConfigShowCommand,
          renderer: renderConfigShow,
        },
        {
          name: "validate",
          description: "Validate configuration",
          implemented: true,
          handler: handleConfigValidateCommand,
          renderer: renderConfigValidate,
        },
      ],
    },
    {
      name: "verify",
      description: "Verify repairs",
      implemented: false,
      plannedPhase: "Phase 6",
    },
    {
      name: "rollback",
      description: "Rollback applied changes",
      implemented: false,
      plannedPhase: "Phase 6",
    },
  ];

  for (const cmd of commands) {
    createCommand(cmd, program, context);
  }
}

export async function handleInfoCommand(context: CliContext): Promise<JsonResponse<unknown>> {
  await context.initialize();

  const { sdk, config, version, terminal, interactionMode } = context;
  const projectInfo = sdk.projectInfo;

  const data = {
    version,
    workspace: config.projectPath,
    project: {
      name: projectInfo.name,
      version: projectInfo.version,
      hasPackageJson: projectInfo.hasPackageJson,
      architecture: projectInfo.architecture,
      frameworks: projectInfo.frameworks,
    },
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    configuration: {
      source: (await configHasFile(config.projectPath)) ? "deplix.config.json" : "defaults",
      valid: true,
      logLevel: config.logging.level,
      color: config.logging.color,
      repairMode: config.repairs.mode,
      requireApproval: config.repairs.requireApproval,
    },
    permissions: config.permissions,
    cli: {
      interactionMode,
      terminal: {
        isTTY: terminal.isTTY,
        width: terminal.width,
        height: terminal.height,
        colorSupport: terminal.colorSupport,
        unicodeSupport: terminal.unicodeSupport,
      },
    },
    features: FEATURE_AVAILABILITY,
  };

  return createJsonResponse("info", data);
}

async function configHasFile(projectPath: string): Promise<boolean> {
  try {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    await fs.access(path.join(projectPath, "deplix.config.json"));
    return true;
  } catch {
    return false;
  }
}

export async function handleConfigShowCommand(context: CliContext): Promise<JsonResponse<unknown>> {
  await context.initialize();

  const { config } = context;

  const data = {
    projectPath: config.projectPath,
    logging: config.logging,
    ignoredDirectories: config.ignoredDirectories,
    ignoredFiles: config.ignoredFiles,
    diagnostics: config.diagnostics,
    repairs: config.repairs,
    permissions: config.permissions,
    ai: config.ai,
  };

  return createJsonResponse("config show", data);
}

export async function handleConfigValidateCommand(
  context: CliContext,
): Promise<JsonResponse<unknown>> {
  await context.initialize();

  const data = {
    valid: true,
    projectPath: context.config.projectPath,
  };

  return createJsonResponse("config validate", data);
}

async function renderInfo(context: CliContext, data: unknown): Promise<void> {
  const { output } = context;
  interface InfoData {
    version: string;
    workspace: string;
    project: {
      name?: string;
      version?: string;
      hasPackageJson: boolean;
      architecture: Record<string, unknown>;
      frameworks: string[];
    };
    runtime: { nodeVersion: string; platform: string; arch: string };
    configuration: {
      source: string;
      valid: boolean;
      logLevel: string;
      color: boolean;
      repairMode: string;
      requireApproval: boolean;
    };
    permissions: {
      allowFileModification: boolean;
      allowCommandExecution: boolean;
      allowNetworkAccess: boolean;
      allowAiTransmission: boolean;
    };
    cli: { interactionMode: string; terminal: { isTTY: boolean; colorSupport: number } };
    features: Record<string, { implemented: boolean; plannedPhase: string }>;
  }
  const d = data as InfoData;

  // Header
  output.heading("Deplix — Project Information");
  output.muted("─".repeat(40));
  output.muted("");

  // Project section
  output.subHeading("Project");
  output.summary({
    title: "",
    items: {
      Workspace: d.workspace,
      Package: d.project.name ?? "N/A",
      Version: d.project.version ?? "N/A",
      "Package.json": d.project.hasPackageJson ? "Detected" : "Not found",
    },
  });

  output.muted("");

  // Runtime section
  output.subHeading("Runtime");
  output.summary({
    title: "",
    items: {
      "Node.js": d.runtime.nodeVersion,
      Platform: `${d.runtime.platform} (${d.runtime.arch})`,
      Terminal: d.cli.terminal.isTTY ? "Interactive" : "Non-interactive",
    },
  });

  output.muted("");

  // Configuration section
  output.subHeading("Configuration");
  output.summary({
    title: "",
    items: {
      Source: d.configuration.source,
      Validation: d.configuration.valid ? "Valid" : "Invalid",
      "Log level": d.configuration.logLevel,
      "Color output": d.configuration.color ? "Enabled" : "Disabled",
      "Repair mode": d.configuration.repairMode,
      "Require approval": d.configuration.requireApproval ? "Yes" : "No",
    },
  });

  output.muted("");

  // Permissions section
  output.subHeading("Permissions");
  output.summary({
    title: "",
    items: {
      "File modification": d.permissions.allowFileModification ? "Allowed" : "Denied",
      "Command execution": d.permissions.allowCommandExecution ? "Allowed" : "Denied",
      "Network access": d.permissions.allowNetworkAccess ? "Allowed" : "Denied",
      "AI transmission": d.permissions.allowAiTransmission ? "Allowed" : "Denied",
    },
  });

  output.muted("");

  // Feature availability section
  output.subHeading("Feature availability");
  const featureLabels: Record<string, string> = {
    scan: "Project scanner",
    basicFix: "Basic repairs",
    diagnostics: "Diagnostics",
    aiFix: "AI integration",
    verify: "Verification",
    rollback: "Rollback",
    infrastructureIntel: "Infrastructure intelligence",
    environmentComparison: "Environment comparison",
    aiIntegration: "AI provider integration",
    securityHardening: "Security hardening",
    reporting: "Reporting and SDK",
    cicdIntegration: "CI/CD integration",
  };

  for (const [feature, info] of Object.entries(d.features)) {
    const label = featureLabels[feature] ?? feature;
    const status = info.implemented ? "Available" : `Planned — ${info.plannedPhase}`;
    output.featureStatus(label, status, info.implemented);
  }
}

async function renderConfigShow(context: CliContext, data: unknown): Promise<void> {
  const { output } = context;
  interface ConfigShowData {
    projectPath: string;
    logging: { level: string; color: boolean };
    ignoredDirectories: string[];
    ignoredFiles: string[];
    diagnostics: Record<string, unknown>;
    repairs: { mode: string; requireApproval: boolean };
    permissions: {
      allowFileModification: boolean;
      allowCommandExecution: boolean;
      allowNetworkAccess: boolean;
      allowAiTransmission: boolean;
    };
    ai?: { provider: string; model?: string; apiKeyEnvVar?: string; baseUrl?: string };
  }
  const d = data as ConfigShowData;

  output.summary({
    title: "Effective Configuration",
    items: {
      "Project path": d.projectPath,
      "Log level": d.logging.level,
      Color: d.logging.color ? "Yes" : "No",
      "Ignored directories": d.ignoredDirectories.join(", "),
      "Ignored files": d.ignoredFiles.join(", "),
      "Repair mode": d.repairs.mode,
      "Require approval": d.repairs.requireApproval ? "Yes" : "No",
      "File modification": d.permissions.allowFileModification ? "Allowed" : "Denied",
      "Command execution": d.permissions.allowCommandExecution ? "Allowed" : "Denied",
      "Network access": d.permissions.allowNetworkAccess ? "Allowed" : "Denied",
      "AI transmission": d.permissions.allowAiTransmission ? "Allowed" : "Denied",
      "AI provider": d.ai?.provider ?? "Not configured",
      "AI model": d.ai?.model ?? "Not configured",
    },
  });
}

export async function renderConfigValidate(context: CliContext, data: unknown): Promise<void> {
  const { output } = context;
  const d = data as { valid: boolean; projectPath: string };
  if (d.valid) {
    output.success(`Configuration is valid: ${d.projectPath}`);
  } else {
    output.error(`Configuration is invalid: ${d.projectPath}`);
  }
}

export async function handleScanCommand(
  context: CliContext,
  options: Record<string, unknown>,
): Promise<JsonResponse<unknown>> {
  await context.initialize();

  const workspace = (options["workspace"] as string) ?? context.config.projectPath;
  const cancellationToken = new CancellationToken();

  const intelligence = await scanProject({
    projectRoot: workspace,
    cancellationToken,
    enabledDetectors: [],
    disabledDetectors: [],
    config: {
      maxFileSize: 5 * 1024 * 1024,
      maxFiles: 10000,
      maxDirectoryDepth: 50,
      maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
      maxConcurrency: 16,
      scanTimeoutMs: 120_000,
      ignoredDirectories: context.config.ignoredDirectories,
      ignoredFiles: context.config.ignoredFiles,
      enableEnvironmentDiscovery: true,
      environmentDiscoveryPolicy: "safe",
    },
  });

  return createJsonResponse("scan", intelligence);
}

export async function renderScan(context: CliContext, data: unknown): Promise<void> {
  const { output } = context;
  const intelligence = data as ProjectIntelligence;
  renderScanResults(output, intelligence);
}
