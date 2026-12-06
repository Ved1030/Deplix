import { posix } from "node:path";
import type TS from "typescript";
import { literalPath, type DiagnosticContext } from "./context.js";
import { sourceSyntax } from "./source.js";

import { importedWorkerConstants } from "./python-constants.js";

const methods = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "exec"]);
const python = /^(?:python|python3(?:\.\d+)?)(?:\.exe)?$/u;
export async function pythonInvocations(
  ctx: DiagnosticContext,
  file: string,
  root: string,
  text: string,
  env?: ReadonlyMap<string, string>,
) {
  const sites: { caller: string; interpreter: string; line: number; path: string }[] = [];
  let incomplete = false;
  if (!text.includes("child_process")) return { sites, incomplete };
  const { ts, source } = await sourceSyntax(ctx, file, text);
  const modules = new Map<string, string>(),
    functions = new Map<string, string>(),
    constants = new Map<string, TS.Expression>();
  const declarations = new Map<string, number>();
  const normalize = (name: string) => name.replace(/^node:/u, "");
  const bind = (name: string, module: string, member?: string) => {
    if (member && module === "child_process" && methods.has(member)) functions.set(name, member);
    else if (!member) modules.set(name, module);
  };
  for (const stmt of source.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const mod = normalize(stmt.moduleSpecifier.text),
        clause = stmt.importClause;
      if (clause?.isTypeOnly) continue;
      if (clause?.name) bind(clause.name.text, mod);
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) bind(named.name.text, mod);
      else if (named)
        for (const item of named.elements)
          if (!item.isTypeOnly)
            bind(item.name.text, mod, item.propertyName?.text ?? item.name.text);
    }
    if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Const))
      continue;
    for (const { name, initializer } of stmt.declarationList.declarations) {
      if (!initializer) continue;
      if (ts.isIdentifier(name)) constants.set(name.text, initializer);
      if (
        !ts.isCallExpression(initializer) ||
        initializer.expression.getText(source) !== "require" ||
        initializer.arguments.length !== 1
      )
        continue;
      const arg = initializer.arguments[0]!;
      if (!ts.isStringLiteral(arg)) continue;
      const mod = normalize(arg.text);
      if (ts.isIdentifier(name)) bind(name.text, mod);
      else if (ts.isObjectBindingPattern(name))
        for (const item of name.elements)
          if (ts.isIdentifier(item.name))
            bind(item.name.text, mod, item.propertyName?.getText(source) ?? item.name.text);
    }
  }
  const nodes: TS.Node[] = [source],
    calls: TS.CallExpression[] = [];
  while (nodes.length) {
    ctx.scan.cancellationToken.throwIfCancelled();
    const n = nodes.pop()!;
    if (ts.isCallExpression(n)) calls.push(n);
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer &&
      ts.isArrayLiteralExpression(n.initializer) &&
      ts.isVariableDeclarationList(n.parent) &&
      n.parent.flags & ts.NodeFlags.Const
    )
      constants.set(n.name.text, n.initializer);
    if (
      ts.isIdentifier(n) &&
      "name" in n.parent &&
      n.parent.name === n &&
      !ts.isPropertyAccessExpression(n.parent) &&
      !ts.isPropertyAssignment(n.parent)
    )
      declarations.set(n.text, (declarations.get(n.text) ?? 0) + 1);
    ts.forEachChild(n, (child) => {
      nodes.push(child);
    });
  }
  const imported = await importedWorkerConstants(ctx, file, root, source, ts);
  function value(expr: TS.Expression | undefined, depth = 0): string | undefined {
    if (!expr || depth > 6) return;
    if (ts.isStringLiteralLike(expr)) return expr.text;
    if (ts.isIdentifier(expr) && declarations.get(expr.text) === 1) {
      const val = imported.get(expr.text);
      if (typeof val === "string") return val;
    }
    if (env && !declarations.has("process")) {
      const key = /^process\.env\.([A-Za-z_]\w*)$/u.exec(expr.getText(source))?.[1];
      if (key) return env.get(key);
      if (
        ts.isBinaryExpression(expr) &&
        [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(
          expr.operatorToken.kind,
        )
      )
        return value(expr.left, depth + 1);
      if (ts.isCallExpression(expr) && !expr.arguments.length && ts.isIdentifier(expr.expression)) {
        const fn = source.statements.find(
          (s) => ts.isFunctionDeclaration(s) && s.name?.text === expr.expression.getText(source),
        );
        if (
          fn &&
          ts.isFunctionDeclaration(fn) &&
          !fn.parameters.length &&
          declarations.get(expr.expression.text) === 1
        ) {
          const first = fn.body?.statements[0];
          if (
            first &&
            ts.isIfStatement(first) &&
            ts.isReturnStatement(first.thenStatement) &&
            first.thenStatement.expression?.getText(source) === first.expression.getText(source)
          )
            return value(first.expression, depth + 1);
        }
      }
    }
    if (ts.isIdentifier(expr) && (declarations.get(expr.text) ?? 0) <= 1)
      return value(constants.get(expr.text), depth + 1);
  }
  function pathFor(expr: TS.Expression | undefined, base: string, depth = 0): string | undefined {
    if (!expr || depth > 6) return;
    if (ts.isIdentifier(expr) && expr.text === "__dirname" && !declarations.has("__dirname"))
      return posix.dirname(file);
    if (ts.isIdentifier(expr) && declarations.get(expr.text) === 1)
      return constants.has(expr.text)
        ? pathFor(constants.get(expr.text), base, depth + 1)
        : literalPath(base, value(expr));
    if (
      ts.isCallExpression(expr) &&
      ts.isPropertyAccessExpression(expr.expression) &&
      ["join", "resolve"].includes(expr.expression.name.text)
    ) {
      const obj = expr.expression.expression.getText(source);
      if (modules.get(obj) !== "path" || declarations.get(obj) !== 1 || expr.arguments.length > 8)
        return;
      let path = pathFor(expr.arguments[0], base, depth + 1);
      for (const arg of expr.arguments.slice(1)) path = path && literalPath(path, value(arg));
      return path;
    }
    return literalPath(base, value(expr));
  }
  for (const call of calls.reverse()) {
    const target = call.expression;
    const obj = ts.isPropertyAccessExpression(target)
      ? target.expression.getText(source)
      : target.getText(source);
    const method =
      ts.isPropertyAccessExpression(target) && modules.get(obj) === "child_process"
        ? target.name.text
        : functions.get(obj);
    if (!method || !methods.has(method)) continue;
    if (declarations.get(obj) !== 1 || declarations.has("require")) {
      incomplete = true;
      continue;
    }
    const [exe, argv, options] = call.arguments;
    const tool = value(exe);
    if (!tool) {
      incomplete = true;
      continue;
    }
    let path: string | undefined;
    if (method === "exec") {
      if (!python.test(tool.split(/\s+/u)[0] ?? "")) continue;
      const match = /^\S+\s+([\w./-]+\.py)(?:\s+[\w./-]+)*$/u.exec(tool);
      if (match && !argv) path = literalPath(root, match[1]);
    } else {
      if (!python.test(posix.basename(tool)) || (tool.includes("/") && !tool.startsWith("/")))
        continue;
      let cwd: string | undefined = root;
      if (options && !ts.isFunctionExpression(options) && !ts.isArrowFunction(options)) {
        if (!ts.isObjectLiteralExpression(options)) cwd = undefined;
        else
          for (const field of options.properties) {
            if (!ts.isPropertyAssignment(field) || !ts.isIdentifier(field.name)) {
              cwd = undefined;
              break;
            }
            if (field.name.text === "cwd") cwd = pathFor(field.initializer, root);
            else if (field.name.text === "env" && tool.startsWith("/")) continue;
            else if (!["stdio", "timeout", "windowsHide", "encoding"].includes(field.name.text)) {
              cwd = undefined;
              break;
            }
          }
      }
      const array =
        argv && ts.isIdentifier(argv) && declarations.get(argv.text) === 1
          ? constants.get(argv.text)
          : argv;
      if (array && array !== argv) {
        let scope: TS.Node | undefined = array.parent;
        while (scope && !ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
        if (!scope || call.pos < array.end || call.pos < scope.pos || call.end > scope.end) {
          incomplete = true;
          continue;
        }
      }
      if (cwd && array && ts.isArrayLiteralExpression(array))
        path = pathFor(array.elements[0], cwd);
      else if (cwd && argv && ts.isIdentifier(argv) && declarations.get(argv.text) === 1) {
        const val = imported.get(argv.text);
        if (Array.isArray(val)) path = literalPath(cwd, val[0]);
      }
    }
    if (!path?.endsWith(".py")) {
      incomplete = true;
      continue;
    }
    sites.push({
      caller: file,
      interpreter: tool.split(/\s+/u)[0]!,
      line: source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1,
      path,
    });
  }
  return { sites, incomplete };
}
