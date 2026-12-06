import type TS from "typescript";
import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { environmentMapping, environmentResolver, serviceEnvironmentFiles } from "./environment.js";
import { pythonTokens } from "./environment-source.js";
import { serviceActivation } from "./compose-selection.js";
import { sourceResolver, sourceSyntax } from "./source.js";
import type { Observation } from "./rules.js";
import { database, internalPort } from "./database-readiness.js";
import { networks } from "./linked.js";
import { provisioningConflict } from "./database-provisioning.js";

const libraries = new Map([
  ["mongoose", ["mongo", "connect"]],
  ["mongodb", ["mongo", "MongoClient"]],
  ["pg", ["postgres", "Client", "Pool"]],
  ["mysql2", ["mysql", "createConnection", "createPool"]],
  ["mysql2/promise", ["mysql", "createConnection", "createPool"]],
  ["@prisma/client", ["prisma", "PrismaClient"]],
  ["sequelize", ["sql", "Sequelize"]],
  ["redis", ["redis", "createClient", "Redis", "from_url"]],
  ["ioredis", ["redis", "Redis"]],
  ["@supabase/supabase-js", ["supabase", "createClient"]],
  ["better-sqlite3", ["sqlite", "Database"]],
  ["node:sqlite", ["sqlite", "DatabaseSync"]],
  ["sqlite3", ["sqlite", "Database", "connect"]],
  ["psycopg", ["postgres", "connect"]],
  ["psycopg2", ["postgres", "connect"]],
  ["sqlalchemy", ["sql", "create_engine"]],
  ["pymongo", ["mongo", "MongoClient"]],
]);

interface Client {
  family: string;
  line: number;
  env?: string | undefined;
  literal?: string | undefined;
  coordinates?: { host: string; port?: string | undefined };
  schemaFallback?: true;
}

async function javascriptClients(
  ctx: DiagnosticContext,
  file: string,
  ts: typeof TS,
  source: TS.SourceFile,
) {
  const modules = new Map<string, string>();
  const imports = new Map<string, { module: string; name: string }>();
  const clients: Client[] = [];
  function requireModule(node: TS.Expression) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]!)
    )
      return node.arguments[0]!.text;
  }
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const module = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (!clause || clause.isTypeOnly || !libraries.has(module)) continue;
      if (clause.name) modules.set(clause.name.text, module);
      const named = clause.namedBindings;
      if (named && ts.isNamespaceImport(named)) modules.set(named.name.text, module);
      if (named && ts.isNamedImports(named))
        for (const item of named.elements)
          if (!item.isTypeOnly)
            imports.set(item.name.text, { module, name: (item.propertyName ?? item.name).text });
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!initializer || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      const module = requireModule(initializer);
      if (ts.isIdentifier(name)) {
        if (module && libraries.has(module)) modules.set(name.text, module);
      } else if (module && libraries.has(module) && ts.isObjectBindingPattern(name)) {
        for (const item of name.elements)
          if (ts.isIdentifier(item.name) && !item.dotDotDotToken)
            imports.set(item.name.text, {
              module,
              name: (item.propertyName ?? item.name).getText(source),
            });
      }
    }
  }

  const resolver = sourceResolver(ctx);
  async function exported(
    origin: string,
    specifier: string,
    name: string,
    mode: "import" | "require",
    depth: number,
  ) {
    if (depth >= 7 || libraries.has(specifier)) return {};
    const result = await resolver.resolve(origin, resolver.manifestFor(origin), specifier, mode);
    if (
      result.state !== "resolved" ||
      !result.target ||
      !ctx.includes(result.target) ||
      !sourcePattern.test(result.target) ||
      resolver.manifestFor(result.target) !== resolver.manifestFor(origin) ||
      ctx.owner(result.target) !== ctx.owner(origin)
    )
      return {};
    const text = await ctx.text(result.target);
    if (text === undefined) return {};
    const { source: target } = await sourceSyntax(ctx, result.target, text);
    if (
      target.statements.some((statement) => {
        if (ts.isImportDeclaration(statement) || ts.isExportAssignment(statement)) return false;
        if (ts.isVariableStatement(statement))
          return !(statement.declarationList.flags & ts.NodeFlags.Const);
        if (!ts.isExpressionStatement(statement)) return true;
        const expression = statement.expression;
        if (ts.isStringLiteral(expression)) return false;
        return (
          mode !== "require" ||
          !ts.isBinaryExpression(expression) ||
          expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !/^(?:module\.exports|exports\.[A-Za-z_]\w*)$/u.test(expression.left.getText(target))
        );
      })
    )
      return {};
    for (const declaration of target.statements) {
      if (ts.isExportAssignment(declaration) && name === "default")
        return argument(declaration.expression, depth + 1, result.target, target);
      if (
        ts.isVariableStatement(declaration) &&
        declaration.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
        declaration.declarationList.flags & ts.NodeFlags.Const
      )
        for (const item of declaration.declarationList.declarations)
          if (ts.isIdentifier(item.name) && item.name.text === name)
            return argument(item.initializer, depth + 1, result.target, target);
      if (
        mode === "require" &&
        ts.isExpressionStatement(declaration) &&
        ts.isBinaryExpression(declaration.expression)
      ) {
        const { left, right, operatorToken } = declaration.expression;
        if (
          operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isPropertyAccessExpression(left)
        )
          continue;
        if (left.expression.getText(target) === "exports" && left.name.text === name)
          return argument(right, depth + 1, result.target, target);
        if (left.getText(target) === "module.exports") {
          if (name === "default") return argument(right, depth + 1, result.target, target);
          if (ts.isObjectLiteralExpression(right))
            for (const item of right.properties)
              if (ts.isPropertyAssignment(item) && item.name.getText(target) === name)
                return argument(item.initializer, depth + 1, result.target, target);
        }
      }
    }
    return {};
  }
  const activeExpressions = new Set<TS.Expression>();
  async function argument(
    node: TS.Expression | undefined,
    depth = 0,
    origin = file,
    tree = source,
  ): Promise<Omit<Client, "family" | "line">> {
    if (!node || depth >= 7) return {};
    ctx.scan.cancellationToken.throwIfCancelled();
    if (activeExpressions.has(node)) return {};
    activeExpressions.add(node);
    try {
      return await resolveArgument(node, depth, origin, tree);
    } finally {
      activeExpressions.delete(node);
    }
  }

  async function resolveArgument(
    node: TS.Expression,
    depth: number,
    origin: string,
    tree: TS.SourceFile,
  ): Promise<Omit<Client, "family" | "line">> {
    if (ts.isStringLiteralLike(node)) return { literal: node.text };
    if (ts.isIdentifier(node)) {
      for (const statement of tree.statements) {
        if (
          ts.isVariableStatement(statement) &&
          statement.declarationList.flags & ts.NodeFlags.Const
        )
          for (const item of statement.declarationList.declarations) {
            if (ts.isIdentifier(item.name) && item.name.text === node.text)
              return argument(item.initializer, depth + 1, origin, tree);
            if (item.initializer && ts.isObjectBindingPattern(item.name)) {
              const mod = requireModule(item.initializer);
              const member = item.name.elements.find(
                (binding) =>
                  !binding.initializer &&
                  !binding.dotDotDotToken &&
                  ts.isIdentifier(binding.name) &&
                  binding.name.text === node.text,
              );
              if (mod && member)
                return exported(
                  origin,
                  mod,
                  (member.propertyName ?? member.name).getText(tree),
                  "require",
                  depth + 1,
                );
            }
          }
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
          const clause = statement.importClause;
          if (!clause || clause.isTypeOnly) continue;
          const member =
            clause.namedBindings && ts.isNamedImports(clause.namedBindings)
              ? clause.namedBindings.elements.find(
                  (item) => !item.isTypeOnly && item.name.text === node.text,
                )
              : undefined;
          const name =
            clause.name?.text === node.text
              ? "default"
              : (member?.propertyName ?? member?.name)?.text;
          if (name)
            return exported(origin, statement.moduleSpecifier.text, name, "import", depth + 1);
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const mod = requireModule(node);
      if (mod) return exported(origin, mod, "default", "require", depth + 1);
      const callee = node.expression;
      if (ts.isIdentifier(callee) && node.arguments.length === 0)
        for (const statement of tree.statements)
          if (
            ts.isFunctionDeclaration(statement) &&
            statement.name?.text === callee.text &&
            !statement.asteriskToken &&
            !statement.parameters.length &&
            statement.body?.statements.length === 1
          ) {
            const returned = statement.body.statements[0]!;
            if (ts.isReturnStatement(returned))
              return argument(returned.expression, depth + 1, origin, tree);
          }
    }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isAsExpression(node)
    )
      return argument(node.expression, depth + 1, origin, tree);
    if (ts.isObjectLiteralExpression(node)) {
      if (node.properties.some((item) => !ts.isPropertyAssignment(item))) return {};
      const fields = new Map(
        node.properties.flatMap((item) =>
          ts.isPropertyAssignment(item) &&
          (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name))
            ? [[item.name.text, item.initializer] as const]
            : [],
        ),
      );
      for (const key of ["connectionString", "url", "datasourceUrl"])
        if (fields.has(key)) return argument(fields.get(key), depth + 1, origin, tree);
      if (fields.has("socket")) return argument(fields.get("socket"), depth + 1, origin, tree);
      const host = fields.get("host");
      const port = fields.get("port");
      if (
        !host ||
        !ts.isStringLiteralLike(host) ||
        !/^(?:[\w.-]+|\[[\da-f:]+\])$/iu.test(host.text)
      )
        return {};
      if (port && !(ts.isStringLiteralLike(port) || ts.isNumericLiteral(port))) return {};
      return { coordinates: { host: host.text, port: port?.text } };
    }
    const base =
      ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
        ? node.expression
        : undefined;
    if (
      !base ||
      !ts.isPropertyAccessExpression(base) ||
      base.name.text !== "env" ||
      !ts.isIdentifier(base.expression) ||
      base.expression.text !== "process"
    )
      return {};
    const env = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)
        ? node.argumentExpression.text
        : undefined;
    return env && /^[A-Za-z_]\w*$/u.test(env) ? { env } : {};
  }

  const pending: TS.Node[] = [...source.statements].reverse();
  for (let count = 0; pending.length && count < 30_000; count++) {
    const node = pending.pop()!;
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const expression = node.expression;
      let binding: { module: string; name: string } | undefined;
      if (ts.isIdentifier(expression)) {
        binding = imports.get(expression.text);
        const module = modules.get(expression.text);
        if (
          module &&
          ["ioredis", "better-sqlite3", "sequelize"].includes(module) &&
          ts.isNewExpression(node)
        )
          binding = { module, name: libraries.get(module)![1]! };
      } else if (
        ts.isPropertyAccessExpression(expression) &&
        ts.isIdentifier(expression.expression)
      ) {
        const module = modules.get(expression.expression.text);
        if (module) binding = { module, name: expression.name.text };
      }
      if (binding) {
        const [family, ...methods] = libraries.get(binding.module)!;
        const config = node.arguments?.[0];
        const objectOnly =
          (binding.module === "pg" && binding.name === "Pool") ||
          (binding.module === "redis" && binding.name === "createClient");
        if (methods.includes(binding.name))
          clients.push({
            family: family!,
            line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
            ...(family === "prisma" && !node.arguments?.length ? { schemaFallback: true } : {}),
            ...(await argument(
              objectOnly && config && ts.isStringLiteralLike(config) ? undefined : config,
            )),
          });
      }
    }
    const children: TS.Node[] = [];
    ts.forEachChild(node, (child) => {
      children.push(child);
    });
    pending.push(...children.reverse());
  }
  return { clients, incomplete: pending.length > 0 };
}

async function pythonClients(
  ctx: DiagnosticContext,
  file: string,
  text: string,
): Promise<Client[]> {
  const tokens = pythonTokens(text);
  const at = (index: number) => tokens[index]?.token;
  const modules = new Map<string, string>();
  const methods = new Map<string, string>();
  const clients: Client[] = [];
  const config = new Map<string, { module: string; name: string }>();
  for (let i = 0; i < tokens.length; i++) {
    const token = at(i)!;
    if (token === "import" && libraries.has(at(i + 1) ?? ""))
      modules.set(at(at(i + 2) === "as" ? i + 3 : i + 1)!, at(i + 1)!);
    if (token === "from" && at(i + 2) === "import") {
      const [family, ...names] = libraries.get(at(i + 1) ?? "") ?? [];
      if (family && names.includes(at(i + 3) ?? ""))
        methods.set(at(at(i + 4) === "as" ? i + 5 : i + 3)!, family);
      else if (
        !family &&
        /^[A-Za-z_]\w*$/u.test(at(i + 1) ?? "") &&
        /^[A-Za-z_]\w*$/u.test(at(i + 3) ?? "")
      )
        config.set(at(at(i + 4) === "as" ? i + 5 : i + 3)!, {
          module: at(i + 1)!,
          name: at(i + 3)!,
        });
    }
    const [family, ...names] = libraries.get(modules.get(token) ?? "") ?? [];
    const member = family && at(i + 1) === "." && names.includes(at(i + 2) ?? "");
    const classFactory =
      member && at(i + 2) === "Redis" && at(i + 3) === "." && at(i + 4) === "from_url";
    const open = classFactory ? i + 5 : member ? i + 3 : i + 1;
    const selected = member ? family : methods.get(token);
    if (!selected || at(open) !== "(" || ["import", "as", "def", "."].includes(at(i - 1) ?? ""))
      continue;
    const first = at(open + 1);
    const keyword =
      at(open + 2) === "=" && ["dsn", "conninfo", "host", "url", "database"].includes(first ?? "");
    const start = open + (keyword ? 3 : 1);
    let direct = at(start);
    const imported = direct && config.get(direct);
    if (imported) {
      const target = posix.join(posix.dirname(file), imported.module + ".py");
      if (
        ctx.entries.has(target) &&
        ctx.includes(target) &&
        ctx.owner(target) === ctx.owner(file)
      ) {
        const source = await ctx.text(target);
        const assignments = source?.split(/\r?\n/u).flatMap((line) => {
          const match = /^([A-Za-z_]\w*)\s*=\s*(["'][^"'\\]*["'])\s*$/u.exec(line);
          return match?.[1] === imported.name ? [match[2]!] : [];
        });
        if (assignments?.length === 1) direct = assignments[0];
      }
    }
    const uriArgument = !(selected === "redis" && at(i + 2) === "Redis" && !classFactory);
    const literal =
      uriArgument && /^["'][^"'\\]*["']$/u.test(direct ?? "") ? direct!.slice(1, -1) : undefined;
    const envCall =
      direct === "os" &&
      at(start + 1) === "." &&
      ((at(start + 2) === "getenv" && at(start + 3) === "(") ||
        (at(start + 2) === "environ" && at(start + 3) === "["));
    const env = envCall ? /^["']([A-Za-z_]\w*)["']$/u.exec(at(start + 4) ?? "")?.[1] : undefined;
    clients.push({ family: selected, line: tokens[i]!.line, literal, env });
  }
  return clients;
}

const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx|py)$/u;
const packages = [...libraries.keys()].filter(
  (name) => !name.includes("/") || name.startsWith("@"),
);
function databaseManifests(ctx: DiagnosticContext) {
  return [...ctx.parsed.json].flatMap(([file, manifest]) => {
    if (posix.basename(file) !== "package.json" || !ctx.includes(file)) return [];
    const deps = record(record(manifest)["dependencies"]);
    return packages.some((name) => Object.hasOwn(deps, name)) ? [posix.dirname(file)] : [];
  });
}

export function databaseSourceApplies(ctx: DiagnosticContext) {
  return (
    databaseManifests(ctx).length > 0 ||
    [...ctx.entries.keys()].some((file) => file.endsWith(".py") && ctx.includes(file))
  );
}

function nearestManifest(ctx: DiagnosticContext, file: string) {
  let directory = posix.dirname(file);
  while (directory !== "." && !ctx.parsed.json.has(posix.join(directory, "package.json")))
    directory = posix.dirname(directory);
  return directory;
}

function sourceServices(ctx: DiagnosticContext, file: string) {
  const matches = [];
  for (const [composeFile, compose] of ctx.compose)
    for (const [service, raw] of Object.entries(compose.services)) {
      const config = record(raw);
      if (serviceActivation(config, ctx.composeSelection?.profiles) !== "active") continue;
      const build = record(config["build"]);
      const root = literalPath(
        posix.dirname(composeFile),
        typeof config["build"] === "string"
          ? config["build"]
          : config["build"]
            ? (build["context"] ?? ".")
            : undefined,
      );
      const command = config["command"];
      if (
        !root ||
        !Array.isArray(command) ||
        command.length !== 2 ||
        !["node", "python", "python3"].includes(String(command[0])) ||
        literalPath(root, command[1]) !== file ||
        ["extends", "entrypoint", "working_dir", "volumes"].some((key) =>
          Object.hasOwn(config, key),
        )
      )
        continue;
      const dockerfile = literalPath(root, build["dockerfile"] ?? "Dockerfile");
      matches.push({ composeFile, compose, config, service, dockerfile });
    }
  return matches;
}

function endpointAssessment(
  value: string,
  family: string,
  deployment: ReturnType<typeof sourceServices>[number] | undefined,
) {
  if (family === "sqlite")
    return {
      state: /^(?:postgres(?:ql)?|mysql|mongodb|redis):\/\//u.test(value)
        ? "contradictory"
        : "resolved",
    } as const;
  if (family === "supabase")
    return { state: /^https?:\/\//u.test(value) ? "resolved" : "incomplete" } as const;
  const protocol =
    /^(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|valkey):\/\//u.exec(value)?.[1];
  if (!protocol || /\$|\s|%(?![\da-f]{2})/iu.test(value)) return { state: "incomplete" } as const;
  const expected = protocol.startsWith("postgres")
    ? "postgres"
    : protocol.startsWith("mongo")
      ? "mongo"
      : ["mysql", "mariadb"].includes(protocol)
        ? "mysql"
        : "redis";
  if (family !== expected && !["sql", "prisma"].includes(family))
    return { state: "contradictory" } as const;
  if (protocol === "mongodb+srv") return { state: "resolved" } as const;
  const authority = value.slice(protocol.length + 3).split(/[/?#]/u, 1)[0] ?? "";
  const hosts = authority.slice(authority.lastIndexOf("@") + 1).split(",");
  if (hosts.length > 8 || (hosts.length > 1 && !["postgres", "mongo"].includes(expected)))
    return { state: "incomplete" } as const;
  const valid = hosts.flatMap((host) => {
    const match = /^(\[[\da-f:]+\]|[\w.-]+)(?::(\d+))?$/iu.exec(host);
    return match && (match[2] === undefined || (+match[2] > 0 && +match[2] <= 65535))
      ? [{ host: match[1]!, port: match[2] }]
      : [];
  });
  if (!valid.length) return { state: "contradictory" } as const;
  const targets: string[] = [];
  let uncertain = valid.length !== hosts.length;
  for (const { host, port } of valid) {
    if (!deployment) continue;
    const target = record(deployment.compose.services[host]);
    const vendor = database(target);
    if (!vendor) {
      uncertain ||= /^(?:localhost|127\.|\[::1\])/u.test(host);
      continue;
    }
    targets.push(host);
    const expectedPort = internalPort(target);
    uncertain ||=
      vendor.family !== expected ||
      !expectedPort ||
      (!!port && +port !== expectedPort) ||
      [target, deployment.config].some((config) => Object.hasOwn(config, "network_mode")) ||
      !networks(deployment.config).some((net) => networks(target).includes(net));
  }
  return { state: uncertain ? "incomplete" : "resolved", targets } as const;
}

export async function inspectDatabaseSources(ctx: DiagnosticContext) {
  const observations: Observation[] = [];
  let incomplete = false;
  let recognized = false;
  const manifests = new Set(databaseManifests(ctx));
  const startups = new Set<string>();
  for (const directory of manifests) {
    const manifest = record(ctx.parsed.json.get(posix.join(directory, "package.json")));
    const start = record(manifest["scripts"])["start"];
    const command = typeof start === "string" ? /^node\s+([\w./-]+)$/u.exec(start)?.[1] : undefined;
    const path = literalPath(directory, command);
    if (path && nearestManifest(ctx, path) === directory) startups.add(path);
  }
  const files = [...ctx.entries.values()].filter(
    (entry) =>
      !entry.isDirectory &&
      sourcePattern.test(entry.relativePath) &&
      ctx.includes(entry.relativePath) &&
      (entry.relativePath.endsWith(".py") ||
        manifests.has(nearestManifest(ctx, entry.relativePath))),
  );
  files.sort((a, b) => Number(startups.has(b.relativePath)) - Number(startups.has(a.relativePath)));
  for (const { relativePath: file } of files.slice(0, 256)) {
    ctx.scan.cancellationToken.throwIfCancelled();
    const text = await ctx.text(file, startups.has(file));
    if (text === undefined) {
      incomplete = true;
      continue;
    }
    if (!packages.some((name) => text.includes(name))) continue;
    const python = file.endsWith(".py");
    let clients: Client[];
    try {
      if (python) clients = await pythonClients(ctx, file, text);
      else {
        const { ts, source } = await sourceSyntax(ctx, file, text);
        const analysis = await javascriptClients(ctx, file, ts, source);
        clients = analysis.clients;
        incomplete ||= analysis.incomplete;
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      incomplete = true;
      continue;
    }
    if (!clients.length) continue;
    recognized = true;
    const deployments = sourceServices(ctx, file);
    const deployment = deployments.length === 1 ? deployments[0] : undefined;
    for (const client of clients) {
      if (client.schemaFallback) {
        const schemaFile = posix.join(nearestManifest(ctx, file), "prisma/schema.prisma");
        const schema = ctx.entries.has(schemaFile) ? await ctx.text(schemaFile) : undefined;
        const datasource = schema?.match(/^datasource\s+\w+\s*\{[^{}]*\}/gmu);
        if (datasource?.length === 1) {
          const provider = /^(?:[ \t]*)provider\s*=\s*"([a-z]+)"\s*$/mu.exec(datasource[0]!)?.[1];
          const url = /^[ \t]*url\s*=\s*(?:"([^"\\]*)"|env\("([A-Za-z_]\w*)"\))\s*$/mu.exec(
            datasource[0]!,
          );
          if (provider && url) {
            client.family =
              provider === "postgresql" ? "postgres" : provider === "mongodb" ? "mongo" : provider;
            client.literal = url[1];
            client.env = url[2];
          }
        }
      }
      const scheme = { postgres: "postgres", mysql: "mysql", mongo: "mongodb", redis: "redis" }[
        client.family as "postgres" | "mysql" | "mongo" | "redis"
      ];
      const valueFromCoordinates =
        client.coordinates && scheme
          ? scheme +
            "://" +
            client.coordinates.host +
            (client.coordinates.port === undefined ? "" : ":" + client.coordinates.port)
          : undefined;
      let value = client.literal ?? valueFromCoordinates;
      let provenance = client.env
        ? "environment-reference"
        : value === undefined
          ? "client-configuration"
          : "literal-configuration";
      if (client.env && deployment) {
        const inline = environmentMapping(deployment.config["environment"]).findLast(
          ([name]) => name === client.env,
        );
        if (inline) {
          value = typeof inline[1] === "string" ? inline[1] : undefined;
          provenance = "compose-environment";
        } else {
          let mayUseImage = true;
          for (const item of serviceEnvironmentFiles(
            deployment.composeFile,
            deployment.config["env_file"],
          ).toReversed()) {
            if (!item.path || item.unknown) {
              mayUseImage = false;
              break;
            }
            if (!ctx.entries.has(item.path)) {
              if (item.required) {
                mayUseImage = false;
                break;
              }
              continue;
            }
            const parsed = await environmentResolver(ctx).readFile(item.path);
            if (!parsed || parsed.parseErrors.length) {
              mayUseImage = false;
              break;
            }
            const declaration = parsed.declarations.findLast(({ name }) => name === client.env);
            if (declaration) {
              mayUseImage = false;
              provenance = "compose-environment-file";
              if (declaration.hasDefault && (!declaration.interpolated || item.raw)) {
                const text = await ctx.text(item.path);
                const line = text?.split(/\r?\n/u)[declaration.line - 1];
                if (line) {
                  const field = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=([^ '"\t#]+)\s*$/u.exec(line);
                  if (field?.[1] === client.env) value = field?.[2];
                }
              }
              break;
            }
          }
          const image = deployment.dockerfile && ctx.parsed.dockerfile.get(deployment.dockerfile);
          if (
            mayUseImage &&
            image &&
            !image.parseErrors.length &&
            image.stages.length === 1 &&
            !image.instructions.some(({ instruction }) => instruction === "ONBUILD")
          ) {
            for (const { instruction, value: declaration } of image.instructions) {
              if (instruction !== "ENV") continue;
              const match = /^([A-Za-z_]\w*)=([^\s"'\\$]+)$/u.exec(declaration);
              if (!match) {
                value = undefined;
              } else if (match[1] === client.env) {
                value = match[2];
                provenance = "image-environment";
              }
            }
          }
        }
      }
      const assessment =
        value === undefined || deployments.length > 1
          ? { state: "incomplete" as const }
          : endpointAssessment(value, client.family, deployment);
      const targetName =
        "targets" in assessment && assessment.targets.length === 1
          ? assessment.targets[0]
          : undefined;
      const targetConfig =
        targetName && deployment ? record(deployment.compose.services[targetName]) : undefined;
      let provisioning: string | undefined;
      if (
        value &&
        targetConfig &&
        (assessment.state === "resolved" || database(targetConfig)?.family === "redis") &&
        serviceActivation(targetConfig, ctx.composeSelection?.profiles) === "active" &&
        !/%(?![\da-f]{2})/iu.test(value)
      ) {
        try {
          provisioning = provisioningConflict(targetConfig, database(targetConfig)!.family, value);
        } catch (error) {
          if (!(error instanceof URIError)) throw error;
          incomplete = true;
        }
      }
      const state = provisioning ? "contradictory" : assessment.state;
      incomplete ||= state === "incomplete";
      const from = ctx.relationships.component(
        "database-client",
        file,
        client.family + ":" + client.line,
        ctx.owner(file),
      );
      if (from) {
        const service =
          deployment &&
          ctx.relationships.component(
            "compose-service",
            deployment.composeFile,
            deployment.service,
            ctx.owner(deployment.composeFile),
          );
        if (service)
          ctx.relationships.relate(
            "workspace-target",
            from,
            service,
            "inferred",
            "observed",
            "literal-service-command",
          );
        const targets =
          "targets" in assessment && assessment.targets.length ? assessment.targets : [undefined];
        for (const name of targets) {
          const target =
            name && deployment
              ? ctx.relationships.component(
                  "compose-service",
                  deployment.composeFile,
                  name,
                  ctx.owner(deployment.composeFile),
                )
              : undefined;
          ctx.relationships.relate(
            client.family === "redis" ? "cache-connection" : "database-connection",
            from,
            target,
            state,
            state === "resolved"
              ? "observed"
              : state === "contradictory"
                ? "incompatible"
                : "unreadable-evidence",
            provenance,
          );
        }
      }
      if (state === "contradictory") {
        observations.push({
          file,
          line: client.line,
          key: "client:" + client.family + ":" + client.line,
          potential: true,
          detail:
            provisioning ??
            "The recognized database client has a conflicting literal protocol or no valid literal endpoint.",
        });
      }
    }
  }
  return { observations, incomplete: incomplete || files.length > 256, recognized };
}
