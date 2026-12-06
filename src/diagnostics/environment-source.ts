import type TS from "typescript";
import { literalCredential } from "../security/credential-evidence.js";

export type ReferenceUse = "ordinary" | "required" | "optional" | "defaulted" | "unsupported";
export interface EnvironmentReference {
  name?: string;
  line: number;
  use: ReferenceUse;
  nonempty?: true;
  credentialLiteral?: true;
  channel: "process" | "vite" | "python" | "schema" | "client-build" | "interpolation";
}

export const variableName = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export function javascriptEnvironment(
  ts: typeof TS,
  source: TS.SourceFile,
): EnvironmentReference[] {
  const references: EnvironmentReference[] = [];
  const line = (node: TS.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const literal = (node: TS.Node | undefined) =>
    node && (ts.isStringLiteralLike(node) || ts.isIdentifier(node)) ? node.text : undefined;
  const shadowsProcess = source.statements.some(
    (statement) =>
      (ts.isFunctionDeclaration(statement) && statement.name?.text === "process") ||
      (ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some(
          ({ name }) => ts.isIdentifier(name) && name.text === "process",
        )),
  );
  const channel = (node: TS.Node): "process" | "vite" | undefined => {
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== "env") return;
    const base = node.expression;
    if (!shadowsProcess && ts.isIdentifier(base) && base.text === "process") return "process";
    if (
      ts.isMetaProperty(base) &&
      base.keywordToken === ts.SyntaxKind.ImportKeyword &&
      base.name.text === "meta"
    )
      return "vite";
  };
  const collect = (
    node: TS.Node,
    origin: EnvironmentReference["channel"],
    use: ReferenceUse,
    name?: string,
  ) => {
    references.push(
      name && variableName.test(name)
        ? {
            name,
            line: line(node),
            use,
            channel: origin,
            ...(use === "required" && (origin === "process" || origin === "vite")
              ? { nonempty: true }
              : {}),
          }
        : { line: line(node), use: "unsupported", channel: origin },
    );
  };
  function useOf(node: TS.Expression): ReferenceUse {
    let subject: TS.Expression = node;
    while (ts.isParenthesizedExpression(subject.parent)) subject = subject.parent;
    const parent = subject.parent;
    if (
      ts.isBinaryExpression(parent) &&
      parent.left === subject &&
      [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(
        parent.operatorToken.kind,
      )
    )
      return "defaulted";
    if (ts.isIfStatement(parent) && parent.expression === subject) return "optional";
    if (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken) {
      const condition = parent.parent;
      if (ts.isIfStatement(condition) && condition.expression === parent) {
        const statement = condition.thenStatement;
        if (
          ts.isThrowStatement(statement) ||
          (ts.isBlock(statement) &&
            statement.statements.length === 1 &&
            ts.isThrowStatement(statement.statements[0]!))
        )
          return "required";
        return "optional";
      }
    }
    return "ordinary";
  }
  const schemas = new Map<string, TS.ObjectLiteralExpression>();
  const libraries = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const { text } = statement.moduleSpecifier;
    if (text !== "zod" && text !== "joi") continue;
    const clause = statement.importClause;
    if (clause?.name) libraries.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements) libraries.add(element.name.text);
  }
  function schemaObject(node: TS.Node | undefined) {
    if (
      !node ||
      !ts.isCallExpression(node) ||
      !ts.isPropertyAccessExpression(node.expression) ||
      node.expression.name.text !== "object" ||
      !ts.isIdentifier(node.expression.expression) ||
      !libraries.has(node.expression.expression.text)
    )
      return;
    const object = node.arguments[0];
    if (object && ts.isObjectLiteralExpression(object)) return object;
  }
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const item of statement.declarationList.declarations) {
      const shape = schemaObject(item.initializer);
      if (shape && ts.isIdentifier(item.name)) schemas.set(item.name.text, shape);
    }
  }
  const isNextConfig = /(?:^|\/)next\.config\.[cm]?[jt]s$/u.test(source.fileName);
  if (isNextConfig) {
    for (const statement of source.statements) {
      const candidate = ts.isExportAssignment(statement)
        ? statement.expression
        : ts.isExpressionStatement(statement) &&
            ts.isBinaryExpression(statement.expression) &&
            statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isPropertyAccessExpression(statement.expression.left) &&
            ts.isIdentifier(statement.expression.left.expression) &&
            statement.expression.left.expression.text === "module" &&
            statement.expression.left.name.text === "exports"
          ? statement.expression.right
          : undefined;
      if (!candidate || !ts.isObjectLiteralExpression(candidate)) continue;
      for (const declaration of candidate.properties) {
        if (
          !ts.isPropertyAssignment(declaration) ||
          literal(declaration.name) !== "env" ||
          !ts.isObjectLiteralExpression(declaration.initializer)
        )
          continue;
        for (const assignment of declaration.initializer.properties) {
          if (!ts.isPropertyAssignment(assignment)) continue;
          const value = assignment.initializer;
          const key = literal(assignment.name);
          if (key && ts.isStringLiteralLike(value) && literalCredential(key, value.text))
            references.push({
              name: key,
              line: line(assignment),
              use: "ordinary",
              channel: "client-build",
              credentialLiteral: true,
            });
          if (
            (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) &&
            channel(value.expression) === "process"
          ) {
            const input = ts.isPropertyAccessExpression(value)
              ? value.name.text
              : ts.isStringLiteralLike(value.argumentExpression)
                ? value.argumentExpression.text
                : undefined;
            if (input) {
              collect(assignment, "client-build", "ordinary", input);
              if (key !== input) collect(assignment, "client-build", "ordinary", key);
            } else collect(assignment, "client-build", "unsupported");
          }
        }
      }
    }
  }
  const pending: TS.Node[] = [source];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const origin = channel(node.expression);
      if (origin) {
        const key = ts.isPropertyAccessExpression(node)
          ? node.name.text
          : ts.isStringLiteralLike(node.argumentExpression)
            ? node.argumentExpression.text
            : undefined;
        collect(node, origin, useOf(node), key);
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isObjectBindingPattern(node.name)
    ) {
      const origin = channel(node.initializer);
      if (origin)
        for (const element of node.name.elements)
          collect(
            element,
            origin,
            element.initializer ? "defaulted" : "ordinary",
            element.dotDotDotToken ? undefined : literal(element.propertyName ?? element.name),
          );
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const call = node.expression;
      const arg = node.arguments[0];
      if (
        arg &&
        channel(arg) === "process" &&
        ["parse", "safeParse", "validate"].includes(call.name.text)
      ) {
        const shape = ts.isIdentifier(call.expression)
          ? schemas.get(call.expression.text)
          : schemaObject(call.expression);
        if (shape)
          for (const item of shape.properties) {
            if (!ts.isPropertyAssignment(item)) {
              collect(item, "schema", "unsupported");
              continue;
            }
            let current: TS.Expression = item.initializer;
            let use: ReferenceUse = call.name.text === "validate" ? "optional" : "required";
            while (
              ts.isCallExpression(current) &&
              ts.isPropertyAccessExpression(current.expression)
            ) {
              const method = current.expression.name.text;
              if (method === "default" || method === "catch") {
                use = "defaulted";
                break;
              }
              if (["optional", "nullish", "required"].includes(method)) {
                use = method === "required" ? "required" : "optional";
                break;
              }
              current = current.expression.expression;
            }
            collect(item, "schema", use, literal(item.name));
          }
      }
    }
    const children: TS.Node[] = [];
    ts.forEachChild(node, (child) => {
      children.push(child);
    });
    pending.push(...children.reverse());
  }
  return references;
}

/** Tokenize the bounded literal Python subset without interpreting comments or string contents. */
export function pythonTokens(text: string) {
  const pattern =
    /#[^\r\n]*|(?:[frbu]{0,2})(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*')|[A-Za-z_]\w*|[^\s]/giu;
  const tokens: { token: string; line: number }[] = [];
  let from = 0;
  let line = 1;
  for (const match of text.matchAll(pattern)) {
    line += text.slice(from, match.index).split("\n").length - 1;
    const token = match[0];
    if (!token.startsWith("#")) tokens.push({ token, line });
    line += token.split("\n").length - 1;
    from = match.index + token.length;
  }
  return tokens;
}

/** Recognize literal os access through Python tokens. */
export function pythonEnvironment(text: string): EnvironmentReference[] {
  const tokens = pythonTokens(text);
  const at = (index: number) => tokens[index]?.token;
  const origins = new Set(["os"]);
  for (let i = 0; i < tokens.length - 3; i++)
    if (at(i) === "import" && at(i + 1) === "os" && at(i + 2) === "as") origins.add(at(i + 3)!);
  const references: EnvironmentReference[] = [];
  for (let i = 0; i < tokens.length - 3; i++) {
    if (!origins.has(at(i)!) || at(i + 1) !== ".") continue;
    let arg = i + 4;
    let use: ReferenceUse;
    if (at(i + 2) === "getenv" && at(i + 3) === "(") use = "optional";
    else if (at(i + 2) === "environ" && at(i + 3) === "[") use = "required";
    else if (
      at(i + 2) === "environ" &&
      at(i + 3) === "." &&
      at(i + 4) === "get" &&
      at(i + 5) === "("
    ) {
      arg = i + 6;
      use = "optional";
    } else continue;
    const name = /^["']([A-Za-z_][A-Za-z0-9_]*)["']$/u.exec(at(arg) ?? "")?.[1];
    const next = at(arg + 1);
    if (!name || !(use === "required" ? next === "]" : next === "," || next === ")")) {
      references.push({ line: tokens[i]!.line, use: "unsupported", channel: "python" });
      continue;
    }
    if (use === "optional" && next === ",") {
      const fallback = at(arg + 2);
      if (fallback === ")" || fallback === "None") use = "optional";
      else if (fallback && /^(?:True|False|[0-9]+|["'])/u.test(fallback)) use = "defaulted";
      else use = "unsupported";
    }
    references.push({ name, line: tokens[i]!.line, use, channel: "python" });
  }
  return references;
}
