import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { sourceSyntax } from "./source.js";
import type TS from "typescript";

export async function tsupArtifacts(ctx: DiagnosticContext, root: string) {
  const files = ["ts", "mts", "cts", "js", "mjs", "cjs"]
    .map((ext) => posix.join(root, "tsup.config." + ext))
    .filter((file) => ctx.entries.has(file));
  if (files.length !== 1) return;
  const file = files[0]!;
  const text = await ctx.text(file);
  if (text === undefined) return;
  const { ts, source } = await sourceSyntax(ctx, file, text);
  const pkg = record(ctx.parsed.json.get(posix.join(root, "package.json")));
  const constants = new Map<string, TS.Expression>();
  let body: TS.Expression | undefined;
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const)
      for (const item of statement.declarationList.declarations)
        if (ts.isIdentifier(item.name) && item.initializer)
          constants.set(item.name.text, item.initializer);
    if (ts.isExportAssignment(statement)) body = statement.expression;
  }
  if (
    body &&
    ts.isCallExpression(body) &&
    ts.isIdentifier(body.expression) &&
    body.expression.text === "defineConfig" &&
    body.arguments.length === 1
  )
    body = body.arguments[0];
  if (!body) return;
  const configurations = ts.isArrayLiteralExpression(body) ? body.elements : [body];
  if (!configurations.length || configurations.length > 16) return;
  const artifacts = new Set<string>();
  const directories = new Set<string>();
  const fields = new Set([
    "entry",
    "format",
    "outDir",
    "outExtension",
    "legacyOutput",
    "platform",
    "esbuildOptions",
  ]);
  function read(
    node: TS.Expression,
    seen: ReadonlySet<string> = new Set(),
  ): Map<string, TS.Expression> | undefined {
    if (ts.isIdentifier(node)) {
      const value = constants.get(node.text);
      if (!value || seen.size >= 4 || seen.has(node.text)) return;
      return read(value, new Set([...seen, node.text]));
    }
    if (!ts.isObjectLiteralExpression(node)) return;
    const output = new Map<string, TS.Expression>();
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const spread = read(property.expression, seen);
        if (!spread) return;
        for (const [name, value] of spread) output.set(name, value);
      } else if (
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ) {
        if (fields.has(property.name.text)) output.set(property.name.text, property.initializer);
      } else {
        if (
          !ts.isMethodDeclaration(property) ||
          !ts.isIdentifier(property.name) ||
          property.name.text !== "esbuildOptions" ||
          property.parameters.length !== 1 ||
          property.body?.statements.length !== 1
        )
          return;
        const parameter = property.parameters[0]!.name;
        const statement = property.body.statements[0]!;
        if (
          !ts.isIdentifier(parameter) ||
          !ts.isExpressionStatement(statement) ||
          !ts.isBinaryExpression(statement.expression)
        )
          return;
        const { left, right, operatorToken } = statement.expression;
        if (
          operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isPropertyAccessExpression(left) ||
          !ts.isIdentifier(left.expression) ||
          left.expression.text !== parameter.text ||
          left.name.text !== "charset" ||
          !ts.isStringLiteral(right) ||
          !["ascii", "utf8"].includes(right.text)
        )
          return;
      }
    }
    return output;
  }
  for (const node of configurations) {
    const config = read(node);
    if (
      !config ||
      config.has("legacyOutput") ||
      config.has("outExtension") ||
      config.has("esbuildOptions")
    )
      return;
    const out = config.get("outDir");
    const directory = literalPath(
      root,
      out && ts.isStringLiteralLike(out) ? out.text : out ? undefined : "dist",
    );
    const entry = config.get("entry");
    if (
      !directory ||
      !entry ||
      !ts.isObjectLiteralExpression(entry) ||
      entry.properties.length > 32
    )
      return;
    const format = config.get("format");
    const modes =
      format && ts.isArrayLiteralExpression(format) ? [...format.elements] : format ? [format] : [];
    if (modes.some((item) => !ts.isStringLiteralLike(item) || !["esm", "cjs"].includes(item.text)))
      return;
    const modulePackage = pkg["type"] === "module";
    directories.add(directory);
    for (const item of entry.properties) {
      if (
        !ts.isPropertyAssignment(item) ||
        !(ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) ||
        !ts.isStringLiteralLike(item.initializer)
      )
        return;
      if (
        !literalPath(root, item.initializer.text) ||
        !/^[\w-]+(?:\/[\w-]+)*$/u.test(item.name.text)
      )
        return;
      for (const mode of modes.length
        ? modes.map((item) => (item as TS.StringLiteral).text)
        : ["cjs"]) {
        const ext =
          mode === "esm" ? (modulePackage ? ".js" : ".mjs") : modulePackage ? ".cjs" : ".js";
        artifacts.add(posix.join(directory, item.name.text + ext));
      }
    }
  }
  return { file, directory: directories.size === 1 ? [...directories][0] : undefined, artifacts };
}
