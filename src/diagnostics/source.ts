import { isBuiltin } from "node:module";
import { posix } from "node:path";
import type TS from "typescript";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const sections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const importCache = new WeakMap<DiagnosticContext, Map<string, ReturnType<typeof sourceImports>>>();

async function inspectImports(ctx: DiagnosticContext, file: string) {
  const cache = importCache.get(ctx) ?? new Map<string, ReturnType<typeof sourceImports>>();
  importCache.set(ctx, cache);
  const previous = cache.get(file);
  const text = await ctx.text(file);
  if (text === undefined) return;
  if (previous) return previous;
  const imports = /\b(?:import|export|require)\b/u.test(text)
    ? sourceImports((await import("typescript")).default, file, text)
    : [];
  cache.set(file, imports);
  return imports;
}

function manifestFor(ctx: DiagnosticContext, file: string) {
  let directory = posix.dirname(file);
  for (;;) {
    const manifest = posix.join(directory, "package.json");
    if (ctx.entries.has(manifest)) return manifest;
    if (directory === ".") return;
    directory = posix.dirname(directory);
  }
}

export function sourceImports(ts: typeof TS, file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const imports: Array<{ specifier: string; line: number }> = [];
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
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const initializer = declaration.initializer;
        if (
          initializer &&
          ts.isCallExpression(initializer) &&
          initializer.arguments.length === 1 &&
          (initializer.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (/\.cjs$/u.test(file) &&
              ts.isIdentifier(initializer.expression) &&
              initializer.expression.text === "require"))
        ) {
          const argument = initializer.arguments[0];
          if (argument) nodes.push(argument);
        }
      }
    }
    for (const node of nodes) {
      if (ts.isStringLiteralLike(node))
        imports.push({
          specifier: node.text,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        });
    }
  }
  return imports;
}

export const sourceRule: DiagnosticRule = {
  id: "DEP-005",
  category: "dependencies",
  title: "Runtime source import has no local dependency declaration",
  description:
    "Parse literal JavaScript and TypeScript imports and compare them with the nearest package manifest.",
  technologies: ["Node.js", "JavaScript", "TypeScript"],
  severity: "warning",
  impact: "A clean deployment may be unable to resolve the imported package.",
  recommendation:
    "Review the import and declare its package in the owning manifest if it is required at runtime.",
  verification: "Check the owning package manifest and its deployment package-resolution settings.",
  unavailableCode: "read-limit",
  unavailableReason: "Some eligible source files could not be read within the diagnostic limits.",
  applies: (ctx) =>
    [...ctx.entries.values()].some(
      (entry) =>
        !entry.isDirectory &&
        sourcePattern.test(entry.relativePath) &&
        ctx.includes(entry.relativePath) &&
        manifestFor(ctx, entry.relativePath),
    ),
  evaluate: async (ctx) => {
    const findings: Observation[] = [];
    let incomplete = false;
    let unsupported = false;
    let inspected = false;
    for (const { relativePath: file, isDirectory } of ctx.entries.values()) {
      if (isDirectory || !sourcePattern.test(file)) continue;
      if (/\.d\.[cm]?ts$/u.test(file) || !ctx.includes(file)) {
        ctx.excludeRead(file);
        continue;
      }
      const manifestFile = manifestFor(ctx, file);
      if (!manifestFile || !ctx.parsed.json.has(manifestFile)) {
        ctx.excludeRead(file);
        continue;
      }
      const directory = posix.dirname(manifestFile);
      const manifest = record(ctx.parsed.json.get(manifestFile));
      const config = record(ctx.parsed.json.get(posix.join(directory, "tsconfig.json")));
      const compiler = record(config["compilerOptions"]);
      // Aliases and custom resolution can make otherwise bare imports local.
      if (
        config["extends"] ||
        compiler["baseUrl"] ||
        compiler["paths"] ||
        ["next", "vite", "webpack", "rollup", "nuxt"].some((tool) =>
          sections.some((section) => Object.hasOwn(record(manifest[section]), tool)),
        )
      ) {
        ctx.excludeRead(file);
        unsupported = true;
        continue;
      }
      const imports = await inspectImports(ctx, file);
      if (imports === undefined) {
        incomplete = true;
        continue;
      }
      inspected = true;
      for (const { specifier, line } of imports) {
        if (isBuiltin(specifier) || specifier.startsWith("#")) continue;
        const name = /^(@[a-z0-9_.-]+\/[a-z0-9_.-]+|[a-z0-9_][a-z0-9_.-]*)(?:\/[\w./-]+)?$/u.exec(
          specifier,
        )?.[1];
        if (
          !name ||
          name === manifest["name"] ||
          sections.some((section) => Object.hasOwn(record(manifest[section]), name))
        )
          continue;
        if (
          directory !== "." &&
          sections.some((section) =>
            Object.hasOwn(record(record(ctx.parsed.json.get("package.json"))[section]), name),
          )
        )
          continue;
        findings.push({
          file,
          line,
          key: name,
          applicationFile: manifestFile,
          potential: true,
          detail:
            "A literal runtime import names a package absent from the inspected dependency declarations.",
          expected:
            "The runtime package resolves through the owning application's deployment configuration.",
          evidence: [
            {
              file: manifestFile,
              detail: "The package name is absent from the manifest dependency sections.",
            },
          ],
        });
      }
    }
    if (!inspected && unsupported && !incomplete)
      return {
        observations: findings,
        incomplete: true,
        reasonCode: "unsupported-syntax",
        reason: "Import candidates require custom resolution that this check does not support.",
      };
    return incomplete ? { observations: findings, incomplete } : findings;
  },
};

export const relativeImportRule: DiagnosticRule = {
  ...sourceRule,
  id: "DEP-006",
  title: "Literal Node.js ESM import target is missing",
  description: "Resolve explicit relative .mjs imports in native Node.js module files.",
  recommendation: "Restore the target module or correct its path relative to the importing file.",
  applies: (ctx) =>
    [...ctx.entries.keys()].some((file) => file.endsWith(".mjs") && ctx.includes(file)),
  evaluate: async (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const file of ctx.entries.keys()) {
      if (!file.endsWith(".mjs") || !ctx.includes(file)) continue;
      const imports = await inspectImports(ctx, file);
      if (imports === undefined) {
        incomplete = true;
        continue;
      }
      for (const { specifier, line } of imports) {
        if (!/^\.\.?\/[\w./-]+\.(?:mjs|cjs|js)$/u.test(specifier)) continue;
        const target = literalPath(posix.dirname(file), specifier);
        if (target && (await ctx.missing(target)))
          observations.push({
            file,
            line,
            key: target,
            potential: true,
            detail: "A literal native ESM import points to an absent local module.",
            expected: "The relative module exists when the application starts.",
          });
      }
    }
    return incomplete ? { observations, incomplete } : observations;
  },
};
