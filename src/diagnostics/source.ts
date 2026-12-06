import { isBuiltin } from "node:module";
import type TS from "typescript";
import type { DiagnosticContext } from "./context.js";
import { SourceResolver, type Resolution } from "./source-resolution.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const syntaxCache = new WeakMap<DiagnosticContext, Map<string, TS.SourceFile>>();
const importCache = new WeakMap<DiagnosticContext, Map<string, ReturnType<typeof sourceImports>>>();
const resolvers = new WeakMap<DiagnosticContext, SourceResolver>();
const resultCache = new WeakMap<DiagnosticContext, Map<string, Resolution>>();

export function sourceResolver(ctx: DiagnosticContext) {
  const current = resolvers.get(ctx);
  if (current) return current;
  const resolver = new SourceResolver(ctx);
  resolvers.set(ctx, resolver);
  return resolver;
}

export async function sourceSyntax(ctx: DiagnosticContext, file: string, text: string) {
  const ts = (await import("typescript")).default;
  const cache = syntaxCache.get(ctx) ?? new Map<string, TS.SourceFile>();
  syntaxCache.set(ctx, cache);
  const source = cache.get(file) ?? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  cache.set(file, source);
  return { ts, source };
}

export async function inspectImports(ctx: DiagnosticContext, file: string, startup = false) {
  const cache = importCache.get(ctx) ?? new Map<string, ReturnType<typeof sourceImports>>();
  importCache.set(ctx, cache);
  const previous = cache.get(file);
  const text = await ctx.text(file, startup);
  if (text === undefined) return;
  if (previous) return previous;
  let imports: ReturnType<typeof sourceImports> = [];
  if (/\b(?:import|export|require)\b/u.test(text)) {
    try {
      const { ts, source } = await sourceSyntax(ctx, file, text);
      imports = sourceImports(ts, file, text, source);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return undefined;
    }
  }
  cache.set(file, imports);
  return imports;
}

export function sourceImports(
  ts: typeof TS,
  file: string,
  text: string,
  source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false),
) {
  const dynamicImports = /\bimport\s*[(/]/u.test(text);
  const imports: Array<{ specifier?: string; line: number; mode: "import" | "require" }> = [];
  const declaresRequire = source.statements.some(
    (statement) =>
      (ts.isFunctionDeclaration(statement) && statement.name?.text === "require") ||
      (ts.isImportDeclaration(statement) && statement.importClause?.name?.text === "require") ||
      (ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          ({ name }) => ts.isIdentifier(name) && name.text === "require",
        )),
  );
  const push = (node: TS.Node, mode: "import" | "require" = "import") =>
    imports.push({
      ...(ts.isStringLiteralLike(node) ? { specifier: node.text } : {}),
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      mode,
    });
  // Restrict require() to unguarded top-level CommonJS initializers.
  for (const statement of source.statements) {
    const nodes: TS.Node[] = [];
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (
        !clause?.isTypeOnly &&
        !(
          clause &&
          !clause.name &&
          bindings &&
          ts.isNamedImports(bindings) &&
          bindings.elements.length &&
          bindings.elements.every((element) => element.isTypeOnly)
        )
      )
        nodes.push(statement.moduleSpecifier);
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.isTypeOnly &&
      statement.moduleSpecifier
    ) {
      const clause = statement.exportClause;
      if (
        !clause ||
        !ts.isNamedExports(clause) ||
        !clause.elements.length ||
        !clause.elements.every((item) => item.isTypeOnly)
      )
        nodes.push(statement.moduleSpecifier);
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      !statement.isTypeOnly &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression
    ) {
      push(statement.moduleReference.expression, "require");
    }
    for (const node of nodes) push(node);

    // Dynamic imports are recognized in any lexical scope. CommonJS require is
    // limited to unconditional top-level shapes to avoid guarded optional loads.
    const pending: TS.Node[] = dynamicImports ? [statement] : [];
    for (let node = pending.pop(); node; node = pending.pop()) {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0];
        if (argument) push(argument);
      }
      const children: TS.Node[] = [];
      ts.forEachChild(node, (child) => {
        children.push(child);
      });
      for (const child of children.reverse()) pending.push(child);
    }

    const initializers = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.map(({ initializer }) => initializer)
      : ts.isExpressionStatement(statement)
        ? [statement.expression]
        : [];
    for (const initializer of initializers) {
      if (
        !declaresRequire &&
        initializer &&
        ts.isCallExpression(initializer) &&
        initializer.arguments.length === 1 &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === "require"
      ) {
        const argument = initializer.arguments[0];
        if (argument) push(argument, "require");
      }
    }
  }
  return imports;
}

function sourceCandidate(file: string) {
  return sourcePattern.test(file) && !/\.d\.[cm]?ts$/u.test(file);
}

async function evaluateSources(ctx: DiagnosticContext, local: boolean) {
  const resolver = sourceResolver(ctx);
  const observations: Observation[] = [];
  const stats = {
    candidates: 0,
    inspected: 0,
    excluded: 0,
    resolved: 0,
    missing: 0,
    ambiguous: 0,
    unsupported: 0,
    incomplete: 0,
  };
  const cache = resultCache.get(ctx) ?? new Map<string, Resolution>();
  resultCache.set(ctx, cache);
  let unread = false;
  for (const { relativePath: file, isDirectory } of ctx.entries.values()) {
    if (isDirectory || !sourcePattern.test(file)) continue;
    stats.candidates++;
    const manifest = resolver.manifestFor(file);
    if (
      !sourceCandidate(file) ||
      !ctx.includes(file) ||
      (!local && (!manifest || !ctx.parsed.json.has(manifest))) ||
      (local && !manifest && !file.endsWith(".mjs"))
    ) {
      ctx.excludeRead(file);
      stats.excluded++;
      continue;
    }
    const imports = await inspectImports(ctx, file);
    if (!imports) {
      unread = true;
      continue;
    }
    stats.inspected++;
    for (const { specifier, line, mode } of imports) {
      ctx.scan.cancellationToken.throwIfCancelled();
      if (specifier && isBuiltin(specifier)) {
        stats.resolved++;
        continue;
      }
      const key = JSON.stringify([file, specifier, mode]);
      let resolution = cache.get(key);
      if (!resolution) {
        resolution = specifier
          ? await resolver.resolve(file, manifest, specifier, mode)
          : { state: "unsupported" };
        cache.set(key, resolution);
      }
      stats[resolution.state]++;
      if (resolution.state !== "missing" || !specifier) continue;
      const localTarget = /^\.\.?\//u.test(specifier) || !!resolution.evidence;
      if (local !== localTarget) continue;
      const evidence = resolution.evidence ?? (!local ? manifest : undefined);
      observations.push({
        file,
        line,
        key: resolution.target ?? specifier,
        ...(manifest ? { applicationFile: manifest } : {}),
        potential: true,
        detail: local
          ? "A literal import is blocked by a local package map or points to an absent local module."
          : resolution.developmentOnly
            ? "The native startup entry imports a package declared only as a development dependency."
            : "A literal runtime import names a package absent from the inspected dependency declarations.",
        expected: local
          ? "The selected module is present and exposed under the effective package or alias configuration."
          : "The runtime package resolves through the owning application's deployment configuration.",
        ...(evidence
          ? {
              evidence: [
                {
                  file: evidence,
                  detail: local
                    ? "This configuration controls the local import target."
                    : resolution.developmentOnly
                      ? "The owning manifest declares this package only in devDependencies."
                      : "The package name is absent from the manifest dependency sections.",
                },
              ],
            }
          : {}),
      });
    }
  }
  const partial = unread || stats.unsupported + stats.ambiguous + stats.incomplete > 0;
  return {
    observations,
    sourceResolution: stats,
    ...(partial
      ? {
          incomplete: true as const,
          reasonCode: unread
            ? ("read-limit" as const)
            : stats.incomplete
              ? ("missing-evidence" as const)
              : ("unsupported-syntax" as const),
          reason:
            "Some source imports could not be resolved within supported local configuration and inspection limits.",
        }
      : {}),
  };
}

export const sourceRule: DiagnosticRule = {
  id: "DEP-005",
  category: "dependencies",
  title: "Runtime source import has no local dependency declaration",
  description:
    "Compare literal runtime imports with the owning package and supported local module resolution.",
  technologies: ["Node.js", "JavaScript", "TypeScript", "Next.js", "React", "Vite"],
  severity: "warning",
  impact: "A clean deployment may be unable to resolve the imported package.",
  recommendation:
    "Review the import and declare its package in the owning manifest if it is required at runtime.",
  verification: "Check the owning package manifest and its deployment package-resolution settings.",
  unavailableCode: "read-limit",
  unavailableReason: "Some eligible source files could not be read within the diagnostic limits.",
  applies: (ctx) =>
    [...ctx.entries.values()].some(
      ({ relativePath: file, isDirectory }) =>
        !isDirectory &&
        sourceCandidate(file) &&
        ctx.includes(file) &&
        sourceResolver(ctx).manifestFor(file),
    ),
  evaluate: (ctx) => evaluateSources(ctx, false),
};

export const relativeImportRule: DiagnosticRule = {
  ...sourceRule,
  id: "DEP-006",
  title: "Literal import target is missing or blocked by local resolution",
  description:
    "Resolve supported local sources, aliases, and package maps without running project code.",
  recommendation:
    "Restore or export the target module, or correct the import and its local resolution configuration.",
  applies: (ctx) =>
    [...ctx.entries.values()].some(
      ({ relativePath: file, isDirectory }) =>
        !isDirectory &&
        sourceCandidate(file) &&
        ctx.includes(file) &&
        (file.endsWith(".mjs") || sourceResolver(ctx).manifestFor(file)),
    ),
  evaluate: (ctx) => evaluateSources(ctx, true),
};
