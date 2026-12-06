import { lstat } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { safeReadText } from "../utils/fs.js";
import { assertWithinProject } from "../utils/paths.js";
import type { ProjectIntelligence, DetectorContext } from "../scanner/types/index.js";
import { diagnosticScope, isProductionScope } from "./scope.js";
import type { DiagnosticOptions, DiagnosticRuleReads, DiagnosticScope } from "./types.js";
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
  private bytes = 2 * 1024 * 1024;
  private securityPending = false;
  private activeRule: string | undefined;
  private readonly ruleFiles = new Map<string, ReadStatus>();
  private requests = 0;
  private cached = 0;
  private readonly applications;
  private readonly explicitlyDeployed = new Set<string>();
  supplementalBytesRead = 0;

  constructor(
    readonly scan: DetectorContext,
    readonly intelligence: ProjectIntelligence,
    private readonly selectedScope: DiagnosticOptions["scope"] = "production",
    securitySelected = false,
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
    this.applications = [...intelligence.applications].sort(
      (left, right) => right.relativePath.length - left.relativePath.length,
    );
    for (const [file, compose] of this.parsed.compose) {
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
    return this.applications.find(
      ({ relativePath }) => relativePath === "." || file.startsWith(relativePath + "/"),
    )?.id;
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

  async text(file: string): Promise<string | undefined> {
    this.scan.cancellationToken.throwIfCancelled();
    this.requests++;
    const existing = this.reads.get(file);
    if (existing) {
      this.readCounts.reused++;
      this.cached++;
    }
    const read = existing ?? this.read(file);
    if (!existing) this.reads.set(file, read);
    const result = await read;
    // Budget refusals can become readable for the security rule or after its reserve is released.
    if (result.status === "budget" && this.reads.get(file) === read) this.reads.delete(file);
    this.ruleFiles.set(file, result.status);
    this.scan.cancellationToken.throwIfCancelled();
    return result.content;
  }

  private async read(file: string): Promise<ReadResult> {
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
      if (stat.size > 64 * 1024) {
        this.readCounts.oversized++;
        return { status: "oversized" };
      }
      const reserve = this.securityPending && this.activeRule !== "SEC-002" ? 512 * 1024 : 0;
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
