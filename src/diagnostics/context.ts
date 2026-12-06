import { lstat } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { safeReadText } from "../utils/fs.js";
import { assertWithinProject } from "../utils/paths.js";
import type { ProjectIntelligence, DetectorContext } from "../scanner/types/index.js";
import { diagnosticScope, isProductionScope } from "./scope.js";
import type {
  DiagnosticOptions,
  DiagnosticOwnership,
  DiagnosticRuleReads,
  DiagnosticScope,
} from "./types.js";
import type { Observation } from "./rules.js";
import { RelationshipIndex } from "./relationships.js";

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function literalPath(base: string, relative: unknown): string | undefined {
  if (typeof relative !== "string" || !/^[\w ./-]+$/u.test(relative) || relative.startsWith("/"))
    return;
  const path = posix.normalize(posix.join(base, relative));
  if (path !== ".." && !path.startsWith("../")) return path;
}

type ReadStatus = "inspected" | "excluded" | "oversized" | "inaccessible" | "budget";
type ReadResult = { status: ReadStatus; content?: string };

export class DiagnosticContext {
  readonly relationships: RelationshipIndex;
  readonly readCounts = {
    inspected: 0,
    oversized: 0,
    budget: 0,
    inaccessible: 0,
    excluded: 0,
    reused: 0,
  };
  readonly entries;
  readonly parsed;
  private readonly reads = new Map<string, Promise<ReadResult>>();
  private readonly startupReads = new Map<string, Promise<ReadResult>>();
  private readonly reservedDenials = new Set<string>();
  private bytes = 2 * 1024 * 1024;
  private securityPending = false;
  private activeRule: string | undefined;
  private readonly ruleFiles = new Map<string, ReadStatus>();
  private requests = 0;
  private cached = 0;
  private readonly applications: ProjectIntelligence["applications"];
  private readonly boundaries = new Map<string, DiagnosticOwnership>();
  private readonly fileOwners = new Map<string, DiagnosticOwnership>();
  private readonly workspaceOwner: DiagnosticOwnership = {
    kind: "workspace",
    id: "root",
    relativePath: ".",
  };
  private readonly workspace: boolean;
  private readonly explicitlyDeployed = new Set<string>();
  private effectiveCompose?: DetectorContext["parsedFiles"]["compose"];
  get compose() {
    return this.effectiveCompose ?? this.parsed.compose;
  }
  supplementalBytesRead = 0;

  constructor(
    readonly scan: DetectorContext,
    readonly intelligence: ProjectIntelligence,
    private readonly selectedScope: DiagnosticOptions["scope"] = "production",
    securitySelected = false,
    readonly composeSelection?: DiagnosticOptions["compose"],
  ) {
    this.relationships = new RelationshipIndex(20_000, () =>
      scan.cancellationToken.throwIfCancelled(),
    );
    this.entries = new Map(scan.fileInventory.entries.map((entry) => [entry.relativePath, entry]));
    this.parsed = scan.parsedFiles;
    this.securityPending =
      securitySelected &&
      [...this.entries.values()].some(
        (entry) => !entry.isDirectory && /\.(?:[cm]?[jt]sx?|py)$/u.test(entry.relativePath),
      );
    this.applications = intelligence.applications;
    const workspaces = record(this.parsed.json.get("package.json"))["workspaces"];
    this.workspace =
      Array.isArray(workspaces) ||
      Array.isArray(record(workspaces)["packages"]) ||
      this.entries.has("pnpm-workspace.yaml") ||
      this.applications.some(({ type }) => type === "workspace-coordinator");
    for (const entry of this.entries.values()) {
      const file = entry.relativePath;
      if (entry.isDirectory || !/(?:^|\/)(?:package\.json|pyproject\.toml)$/u.test(file)) continue;
      const root = posix.dirname(file);
      this.boundaries.set(root, {
        kind: "package",
        id: root === "." ? "root" : root,
        relativePath: root,
      });
    }
    const usedIds = new Set<string>();
    const duplicateIds = new Set<string>();
    if (this.workspace && !this.applications.some(({ relativePath }) => relativePath === "."))
      usedIds.add("root");
    for (const { id } of this.applications) {
      if (usedIds.has(id)) duplicateIds.add(id);
      usedIds.add(id);
    }
    for (const { id, type, relativePath: scannerPath } of this.applications) {
      const relativePath = posix.normalize(scannerPath.replaceAll("\\", "/"));
      const kind =
        type === "workspace-coordinator"
          ? "workspace"
          : type === "shared-package" || type === "library" || type === "sdk"
            ? "package"
            : "application";
      this.boundaries.set(relativePath, {
        kind,
        id: duplicateIds.has(id) && relativePath !== "." ? "./" + relativePath : id,
        relativePath,
      });
    }
    if (this.workspace) {
      const manifest = record(this.parsed.json.get("package.json"));
      const start = record(manifest["scripts"])["start"];
      const entry =
        typeof start === "string"
          ? /^(?:node|python[23]?)\s+([\w./-]+)(?:\s|$)/u.exec(start)?.[1]
          : undefined;
      const startupFile = literalPath(".", entry);
      const root = this.boundaries.get(".");
      if (startupFile && this.entries.get(startupFile)?.isDirectory === false) {
        this.boundaries.set(".", { kind: "application", id: "root", relativePath: "." });
      } else if (!root || !this.applications.some(({ relativePath }) => relativePath === ".")) {
        this.boundaries.set(".", this.workspaceOwner);
      }
    }
    this.indexComposeDeployment();
  }

  selectCompose(effective: DetectorContext["parsedFiles"]["compose"]): void {
    this.effectiveCompose = effective;
    this.indexComposeDeployment();
  }

  private indexComposeDeployment(): void {
    this.explicitlyDeployed.clear();
    for (const [file, compose] of this.compose) {
      if (!isProductionScope(diagnosticScope(file))) continue;
      for (const raw of Object.values(compose.services)) {
        const build = record(raw)["build"];
        const root = literalPath(
          posix.dirname(file),
          typeof build === "string" ? build : record(build)["context"],
        );
        if (root && root !== "." && this.entries.get(root)?.isDirectory)
          this.explicitlyDeployed.add(root);
      }
    }
  }

  beginRule(id: string): void {
    this.activeRule = id;
    this.ruleFiles.clear();
    this.requests = 0;
    this.cached = 0;
  }

  excludeRead(file: string): void {
    if (!this.ruleFiles.has(file)) this.ruleFiles.set(file, "excluded");
  }

  recordParsed(file: string): void {
    this.ruleFiles.set(file, "inspected");
  }

  finishRule(): DiagnosticRuleReads | undefined {
    const rule = this.activeRule;
    if (rule === "SEC-002") this.securityPending = false;
    this.activeRule = undefined;
    if (!this.ruleFiles.size && rule !== "ENV-001") return;
    const totals: DiagnosticRuleReads = {
      eligible: this.ruleFiles.size,
      inspected: 0,
      excluded: 0,
      oversized: 0,
      inaccessible: 0,
      budget: 0,
      requests: this.requests,
      cached: this.cached,
      attempts: this.requests - this.cached,
    };
    for (const status of this.ruleFiles.values()) totals[status]++;
    return totals;
  }

  owner(file: string): string | undefined {
    const owner = this.fileOwner(file);
    return "id" in owner ? owner.id : undefined;
  }

  private fileOwner(file: string): DiagnosticOwnership {
    const path = posix.normalize(file.replaceAll("\\", "/"));
    if (posix.isAbsolute(path) || /^(?:[a-z]:|\.\.(?:\/|$))/iu.test(path))
      return { kind: "unresolved" };
    const cached = this.fileOwners.get(path);
    if (cached) return cached;
    let root = posix.dirname(path);
    let owner = this.boundaries.get(root);
    while (!owner && root !== ".") {
      root = posix.dirname(root);
      owner = this.boundaries.get(root);
    }
    const scope = diagnosticScope(path);
    const sharedConfiguration =
      scope === "infrastructure" ||
      scope === "deployment" ||
      /^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?)$/u.test(
        path,
      ) ||
      Array.isArray(record(this.parsed.json.get(path))["references"]);
    const resolved =
      this.workspace && root === "." && sharedConfiguration
        ? this.workspaceOwner
        : (owner ?? { kind: "unresolved" });
    this.fileOwners.set(path, resolved);
    return resolved;
  }

  selectOwner(selector: string): string | undefined {
    const path = posix.normalize(selector.replaceAll("\\", "/"));
    const matches = [...this.boundaries.values()].filter(
      (boundary) =>
        "id" in boundary &&
        (boundary.id === selector ||
          boundary.relativePath === path ||
          this.applications.some(
            (app) =>
              app.relativePath.replaceAll("\\", "/") === boundary.relativePath &&
              app.name === selector,
          ) ||
          record(this.parsed.json.get(posix.join(boundary.relativePath, "package.json")))[
            "name"
          ] === selector),
    );
    const owner = matches.length === 1 ? matches[0] : undefined;
    return owner && "id" in owner ? owner.id : undefined;
  }

  ownership(
    observation: Observation,
    target = this.serviceOwnership(observation),
  ): DiagnosticOwnership {
    return target && "id" in target
      ? target
      : this.fileOwner(observation.applicationFile ?? observation.file);
  }

  serviceOwnership({
    applicationFile,
    file,
    service,
    evidence,
  }: Observation): DiagnosticOwnership | undefined {
    if (service) {
      const sources = this.compose.has(file)
        ? [file]
        : [...new Set(evidence?.map((item) => item.file))];
      const definitions = sources.flatMap((path) => {
        const services = this.compose.get(path)?.services;
        return services && Object.hasOwn(services, service)
          ? [{ path, value: services[service] }]
          : [];
      });
      if (definitions.length > 1) return { kind: "ambiguous" };
      const definition = definitions[0];
      if (applicationFile) return this.fileOwner(applicationFile);
      if (definition) {
        const build = record(definition.value)["build"];
        if (build !== undefined) {
          const root = literalPath(
            posix.dirname(definition.path),
            typeof build === "string" ? build : (record(build)["context"] ?? "."),
          );
          return (root && this.boundaries.get(root)) || { kind: "unresolved" };
        }
      }
      return { kind: "unresolved" };
    }
    return undefined;
  }

  scope(file: string, owner = this.owner(file)): DiagnosticScope {
    const scope = diagnosticScope(file, owner);
    if (
      (scope === "fixture" || scope === "example") &&
      [...this.explicitlyDeployed].some((root) => file.startsWith(root + "/"))
    )
      return "deployment";
    return scope;
  }

  includes(file: string, containsKey = false): boolean {
    const scope = this.scope(file);
    return (
      this.selectedScope === "all" ||
      isProductionScope(scope) ||
      (containsKey && ["test", "fixture", "example", "documentation"].includes(scope))
    );
  }

  /** A missing path is confirmed only after validating a known in-workspace parent. */
  async missing(file: string): Promise<boolean> {
    if (file === "." || this.entries.has(file)) return false;
    const parent = posix.dirname(file);
    if (parent !== "." && !this.entries.get(parent)?.isDirectory) return false;
    try {
      const path = await assertWithinProject(
        this.scan.projectRoot,
        join(this.scan.projectRoot, file),
      );
      await lstat(path);
      return false;
    } catch (error) {
      return (
        record(error)["code"] === "ENOENT" ||
        (error instanceof Error && "code" in error && error.code === "ENOENT")
      );
    }
  }

  async text(file: string, startup = false): Promise<string | undefined> {
    this.scan.cancellationToken.throwIfCancelled();
    this.requests++;
    const reserve = this.securityPending && this.activeRule !== "SEC-002" ? 512 * 1024 : 0;
    const entry = this.entries.get(file);
    const reads =
      startup && entry && !entry.isDirectory && entry.size > 64 * 1024
        ? this.startupReads
        : this.reads;
    const denial = (reads === this.startupReads ? "startup:" : "") + file;
    if (!reserve && this.reservedDenials.delete(denial)) reads.delete(file);
    const existing = reads.get(file);
    if (existing) {
      this.readCounts.reused++;
      this.cached++;
    }
    const read =
      existing ?? this.read(file, reserve, reads === this.startupReads ? 192 * 1024 : 64 * 1024);
    if (!existing) reads.set(file, read);
    const result = await read;
    // The total budget only decreases. A refusal under the reserve can be
    // retried when the security rule can use the full remaining budget.
    if (result.status === "budget" && reserve) this.reservedDenials.add(denial);
    this.ruleFiles.set(file, result.status);
    this.scan.cancellationToken.throwIfCancelled();
    return result.content;
  }

  private async read(file: string, reserve: number, limit: number): Promise<ReadResult> {
    this.scan.cancellationToken.throwIfCancelled();
    const entry = this.entries.get(file);
    if (!entry || entry.isDirectory) {
      this.readCounts.excluded++;
      return { status: "excluded" };
    }
    try {
      const stat = await lstat(entry.absolutePath);
      if (!stat.isFile()) {
        this.readCounts.excluded++;
        return { status: "excluded" };
      }
      if (stat.size > limit) {
        this.readCounts.oversized++;
        return { status: "oversized" };
      }
      if (stat.size > Math.max(0, this.bytes - reserve)) {
        this.readCounts.budget++;
        return { status: "budget" };
      }
      this.bytes -= stat.size;
      const path = await assertWithinProject(this.scan.projectRoot, entry.absolutePath);
      const content = await safeReadText(path, { maxBytes: stat.size });
      this.supplementalBytesRead += stat.size;
      this.readCounts.inspected++;
      return { status: "inspected", content };
    } catch {
      this.readCounts.inaccessible++;
      return { status: "inaccessible" };
    }
  }
}

export function configDirectory(file: string): string {
  return dirname(file).replaceAll("\\", "/");
}
