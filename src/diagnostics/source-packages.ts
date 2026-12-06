import { matchesGlob, posix } from "node:path";
import { semver } from "../utils/semver.js";
import { literalPath, record, type DiagnosticContext } from "./context.js";

const manifests = (ctx: DiagnosticContext) =>
  [...ctx.parsed.json].filter(([file]) => posix.basename(file) === "package.json");

const workspaceCache = new WeakMap<
  DiagnosticContext,
  { file: string; packages: [string, unknown][] }
>();

export function workspacePackages(ctx: DiagnosticContext) {
  const cached = workspaceCache.get(ctx);
  if (cached) return cached;
  const manifest = record(ctx.parsed.json.get("package.json"))["workspaces"];
  const pnpm = "pnpm-workspace.yaml";
  const file = ctx.entries.has(pnpm) ? pnpm : "package.json";
  const declared =
    file === pnpm
      ? record(ctx.parsed.yaml.get(pnpm))["packages"]
      : Array.isArray(manifest)
        ? manifest
        : record(manifest)["packages"];
  if (
    !Array.isArray(declared) ||
    !declared.length ||
    !declared.every(
      (pattern: unknown) =>
        typeof pattern === "string" &&
        /^!?[\w./*-]{1,128}$/u.test(pattern) &&
        !/^(?:!?(?:\/|\.\.\/))/u.test(pattern) &&
        (pattern.match(/\*/gu)?.length ?? 0) <= 6,
    )
  )
    return { file, packages: [] };
  const patterns = (declared as string[]).map((raw) => ({
    exclude: raw.startsWith("!"),
    pattern: raw.replace(/^!/u, "").replace(/^\.\//u, "").replace(/\/$/u, ""),
  }));
  const workspace = {
    file,
    packages: manifests(ctx).filter(([manifestPath]) => {
      if (manifestPath === "package.json") return false;
      const directory = posix.dirname(manifestPath);
      return (
        patterns.some(({ exclude, pattern }) => !exclude && matchesGlob(directory, pattern)) &&
        !patterns.some(({ exclude, pattern }) => exclude && matchesGlob(directory, pattern))
      );
    }),
  };
  workspaceCache.set(ctx, workspace);
  return workspace;
}

export const packageSpecifier =
  /^(@[a-z0-9_.-]+\/[a-z0-9_.-]+|[a-z0-9_][a-z0-9_.-]*)(\/[^\\%?#]+)?$/u;

export function localDependency(manifest: string, specification: string): string | undefined {
  const local = /^(?:file|link|portal):(.*)$/u.exec(specification);
  return local ? literalPath(posix.dirname(manifest), local[1]) : undefined;
}

export function workspaceTarget(name: string, declaration: unknown) {
  if (typeof declaration !== "string" || !declaration.startsWith("workspace:")) return;
  const spec = declaration.slice("workspace:".length);
  if (/^\.\.?\/[\w./-]+$/u.test(spec)) return { name, range: "*", path: spec };
  const selected = /^(@?[\w.-]+(?:\/[\w.-]+)?)@(.+)$/u.exec(spec);
  const range = selected?.[2] ?? spec;
  if (!["*", "^", "~"].includes(range) && !semver.validRange(range)) return;
  return { name: selected?.[1] ?? name, range };
}

export function incompatibleWorkspaceVersion(version: unknown, range: string): boolean {
  return (
    typeof version === "string" &&
    !!semver.valid(version) &&
    !!semver.validRange(range) &&
    !semver.satisfies(version, range)
  );
}
