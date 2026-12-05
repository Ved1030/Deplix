import { lstat } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { safeReadText } from "../utils/fs.js";
import { assertWithinProject } from "../utils/paths.js";
import type { ProjectIntelligence, DetectorContext } from "../scanner/types/index.js";
import { diagnosticScope, isProductionScope } from "./scope.js";
import type { DiagnosticOptions, DiagnosticScope } from "./types.js";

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

export class DiagnosticContext {
  readonly entries;
  readonly parsed;
  private readonly reads = new Map<string, Promise<string | undefined>>();
  private bytes = 2 * 1024 * 1024;
  private readonly applications;
  private readonly explicitlyDeployed = new Set<string>();
  supplementalBytesRead = 0;

  constructor(
    readonly scan: DetectorContext,
    readonly intelligence: ProjectIntelligence,
    private readonly selectedScope: DiagnosticOptions["scope"] = "production",
  ) {
    this.entries = new Map(scan.fileInventory.entries.map((entry) => [entry.relativePath, entry]));
    this.parsed = scan.parsedFiles;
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

  text(file: string): Promise<string | undefined> {
    const existing = this.reads.get(file);
    if (existing) return existing;
    const read = this.read(file);
    this.reads.set(file, read);
    return read;
  }

  private async read(file: string): Promise<string | undefined> {
    this.scan.cancellationToken.throwIfCancelled();
    const entry = this.entries.get(file);
    if (!entry || entry.isDirectory) return;
    try {
      const stat = await lstat(entry.absolutePath);
      if (!stat.isFile() || stat.size > 64 * 1024 || stat.size > this.bytes) return;
      this.bytes -= stat.size;
      const path = await assertWithinProject(this.scan.projectRoot, entry.absolutePath);
      const content = await safeReadText(path, { maxBytes: stat.size });
      this.supplementalBytesRead += stat.size;
      return content;
    } catch {
      return undefined;
    }
  }
}

export function configDirectory(file: string): string {
  return dirname(file).replaceAll("\\", "/");
}
