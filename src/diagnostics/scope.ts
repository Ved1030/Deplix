import { posix } from "node:path";
import type { DiagnosticScope } from "./types.js";

export function diagnosticScope(file: string, owner?: string): DiagnosticScope {
  const segments = file.toLowerCase().split("/");
  const basename = segments.pop() ?? "";
  if (
    segments.some((part) =>
      [
        ".visual-review",
        "test-results",
        "dist",
        "build",
        "coverage",
        ".next",
        "generated",
      ].includes(part),
    )
  )
    return "generated";
  if (
    segments.some((part) => ["__fixtures__", "__mocks__"].includes(part)) ||
    (segments.some((part) => ["test", "tests", "__tests__", "spec"].includes(part)) &&
      segments.some((part) => ["fixtures", "fixture"].includes(part)))
  )
    return "fixture";
  if (segments.includes("docs") || /\.mdx?$/u.test(basename)) return "documentation";
  if (segments.some((part) => ["examples", "samples"].includes(part))) return "example";
  if (
    /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(basename) ||
    (segments.some((part) => ["test", "tests", "__tests__", "spec"].includes(part)) &&
      /\.(?:[cm]?[jt]sx?|py)$/u.test(basename))
  )
    return "test";
  if (/^(?:vitest|jest|eslint|prettier)\.config\./u.test(basename)) return "development";
  if (
    /^dockerfile(?:\.|$)|^(?:docker-)?compose(?:\.|$)|^nginx.*\.conf$|^caddyfile$/u.test(basename)
  )
    return "infrastructure";
  if (
    file.startsWith(".github/workflows/") ||
    /^(?:vercel\.json|railway\.json|render\.ya?ml|fly\.toml|netlify\.toml)$/u.test(basename)
  )
    return "deployment";
  if (posix.dirname(file) === "." && /^(?:package(?:-lock)?\.json|tsconfig\.json)$/u.test(basename))
    return "workspace";
  return owner ? "production" : "unknown";
}

export function isProductionScope(scope: DiagnosticScope): boolean {
  return !["test", "fixture", "example", "documentation", "generated", "development"].includes(
    scope,
  );
}
