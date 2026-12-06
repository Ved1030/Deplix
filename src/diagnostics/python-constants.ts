import { posix } from "node:path";
import type TS from "typescript";
import type { DiagnosticContext } from "./context.js";
import { sourceResolver, sourceSyntax } from "./source.js";

type Literal = string | readonly string[];
// Only pure declaration modules can contribute constant values.
export async function importedWorkerConstants(
  ctx: DiagnosticContext,
  caller: string,
  root: string,
  source: TS.SourceFile,
  ts: typeof TS,
) {
  const cache = new Map<string, Map<string, Literal>>();
  const imports = new Map<string, Literal>();
  async function load(
    from: string,
    spec: string,
    mode: "import" | "require",
    active: Set<string>,
  ): Promise<Map<string, Literal> | undefined> {
    const resolved = await sourceResolver(ctx).resolve(
      from,
      posix.join(root, "package.json"),
      spec,
      mode,
    );
    const path = resolved.target;
    if (
      resolved.state !== "resolved" ||
      !path ||
      ctx.owner(path) !== ctx.owner(caller) ||
      !ctx.includes(path) ||
      active.has(path) ||
      active.size >= 6 ||
      cache.size >= 24
    )
      return;
    if (cache.has(path)) return cache.get(path);
    const text = await ctx.text(path);
    if (text === undefined) return;
    const parsed = (await sourceSyntax(ctx, path, text)).source;
    const exports = new Map<string, Literal>(),
      locals = new Map<string, Literal>();
    function literal(node: TS.Expression | undefined): Literal | undefined {
      if (!node) return;
      if (ts.isStringLiteralLike(node)) return node.text;
      if (ts.isIdentifier(node)) return locals.get(node.text);
      if (ts.isArrayLiteralExpression(node) && node.elements.every(ts.isStringLiteralLike))
        return node.elements.map((el) => (el as TS.StringLiteral).text);
    }
    for (const stmt of parsed.statements) {
      if (ts.isVariableStatement(stmt) && stmt.declarationList.flags & ts.NodeFlags.Const) {
        for (const d of stmt.declarationList.declarations) {
          const val = literal(d.initializer);
          if (!ts.isIdentifier(d.name) || val === undefined) return;
          locals.set(d.name.text, val);
          if (stmt.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword))
            exports.set(d.name.text, val);
        }
      } else if (
        ts.isExportDeclaration(stmt) &&
        stmt.exportClause &&
        ts.isNamedExports(stmt.exportClause)
      ) {
        const values =
          stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
            ? await load(path, stmt.moduleSpecifier.text, "import", new Set([...active, path]))
            : locals;
        for (const el of stmt.exportClause.elements) {
          const value = values?.get(el.propertyName?.text ?? el.name.text);
          if (value !== undefined) exports.set(el.name.text, value);
        }
      } else if (
        ts.isExpressionStatement(stmt) &&
        ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        stmt.expression.left.getText(parsed) === "module.exports" &&
        ts.isObjectLiteralExpression(stmt.expression.right)
      ) {
        for (const prop of stmt.expression.right.properties) {
          if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) return;
          const val = literal(ts.isPropertyAssignment(prop) ? prop.initializer : prop.name);
          if (val === undefined) return;
          exports.set(prop.name.getText(parsed), val);
        }
      } else return;
    }
    cache.set(path, exports);
    return exports;
  }
  for (const stmt of source.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const named = stmt.importClause?.namedBindings;
      if (!named || !ts.isNamedImports(named) || stmt.importClause?.isTypeOnly) continue;
      const values = await load(caller, stmt.moduleSpecifier.text, "import", new Set([caller]));
      for (const el of named.elements) {
        const val = values?.get(el.propertyName?.text ?? el.name.text);
        if (!el.isTypeOnly && val !== undefined) imports.set(el.name.text, val);
      }
    } else if (ts.isVariableStatement(stmt) && stmt.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of stmt.declarationList.declarations) {
        if (
          !ts.isObjectBindingPattern(d.name) ||
          !d.initializer ||
          !ts.isCallExpression(d.initializer) ||
          d.initializer.expression.getText(source) !== "require"
        )
          continue;
        const spec = d.initializer.arguments[0];
        if (!spec || !ts.isStringLiteral(spec)) continue;
        const values = await load(caller, spec.text, "require", new Set([caller]));
        for (const el of d.name.elements) {
          const val = values?.get((el.propertyName ?? el.name).getText(source));
          if (val !== undefined) imports.set(el.name.getText(source), val);
        }
      }
    }
  }
  return imports;
}
