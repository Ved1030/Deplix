import { posix } from "node:path";
import type TS from "typescript";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import type { DiagnosticRule, Observation } from "./rules.js";
import { dockerRuntime } from "./docker-runtime.js";
import { serviceActivation } from "./compose-selection.js";
import { pythonTokens } from "./environment-source.js";
import { sourceSyntax } from "./source.js";

interface Listener {
  port: number;
  host?: string;
  environment?: string;
}

function port(value: unknown): number | undefined {
  const n = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 65535 ? n : undefined;
}

function publishedTargets(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const short =
      typeof item === "string"
        ? /^(?:(?:[\d.]+|\[[\da-f:]+\]):)?(\d*):(\d+)(?:\/tcp)?$/iu.exec(item)
        : undefined;
    const entry = record(item);
    const published = short ? short[1] : entry["published"];
    const target = port(short ? short[2] : entry["target"]);
    return published !== undefined && target && (!entry["protocol"] || entry["protocol"] === "tcp")
      ? [target]
      : [];
  });
}

function nodeListener(ts: typeof TS, source: TS.SourceFile): Listener | undefined {
  const bindings = new Map<string, "express" | "http" | "createServer">();
  const servers = new Set<string>();
  const listeners: Listener[] = [];
  const library = (name: string) =>
    name === "express"
      ? "express"
      : ["http", "node:http", "https", "node:https"].includes(name)
        ? "http"
        : undefined;
  const requireLibrary = (node: TS.Expression) =>
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "require" &&
    node.arguments[0] &&
    ts.isStringLiteral(node.arguments[0])
      ? library(node.arguments[0].text)
      : undefined;

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const kind = library(statement.moduleSpecifier.text);
      const clause = statement.importClause;
      if (!kind || clause?.isTypeOnly) continue;
      if (clause?.name) bindings.set(clause.name.text, kind);
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) bindings.set(named.name.text, kind);
      if (named && ts.isNamedImports(named) && kind === "http")
        for (const entry of named.elements)
          if (!entry.isTypeOnly && (entry.propertyName ?? entry.name).text === "createServer")
            bindings.set(entry.name.text, "createServer");
    } else if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (!initializer || !ts.isIdentifier(name)) continue;
        const module = requireLibrary(initializer);
        if (module) bindings.set(name.text, module);
        else if (ts.isCallExpression(initializer)) {
          const called = initializer.expression;
          const factory =
            ts.isPropertyAccessExpression(called) && called.name.text === "createServer"
              ? called.expression
              : called;
          const kind = ts.isIdentifier(factory)
            ? bindings.get(factory.text)
            : requireLibrary(factory);
          if (
            (factory === called && (kind === "express" || kind === "createServer")) ||
            (factory !== called && kind === "http")
          )
            servers.add(name.text);
        }
      }
    } else if (ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)) {
      const invocation = statement.expression;
      const target = invocation.expression;
      if (
        !ts.isPropertyAccessExpression(target) ||
        target.name.text !== "listen" ||
        !ts.isIdentifier(target.expression) ||
        !servers.has(target.expression.text)
      )
        continue;
      const [argument, address] = invocation.arguments;
      const environment =
        argument &&
        ts.isBinaryExpression(argument) &&
        [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(
          argument.operatorToken.kind,
        ) &&
        ts.isPropertyAccessExpression(argument.left) &&
        ts.isPropertyAccessExpression(argument.left.expression) &&
        argument.left.expression.name.text === "env" &&
        ts.isIdentifier(argument.left.expression.expression) &&
        argument.left.expression.expression.text === "process";
      const value =
        environment && argument && ts.isBinaryExpression(argument) ? argument.right : argument;
      const number = value && ts.isNumericLiteral(value) ? port(value.text) : undefined;
      if (
        !number ||
        (address &&
          !ts.isStringLiteral(address) &&
          !ts.isArrowFunction(address) &&
          !ts.isFunctionExpression(address))
      )
        return;
      listeners.push({
        port: number,
        ...(environment &&
        argument &&
        ts.isBinaryExpression(argument) &&
        ts.isPropertyAccessExpression(argument.left)
          ? { environment: argument.left.name.text }
          : {}),
        ...(address && ts.isStringLiteral(address) ? { host: address.text } : {}),
      });
    }
  }
  return listeners.length === 1 ? listeners[0] : undefined;
}

function commandListener(command: unknown[]): Listener | undefined {
  const [tool, first] = command;
  const next = tool === "next" && first === "start";
  const vite = tool === "vite" && (first === "preview" || String(first).startsWith("--"));
  const python = tool === "uvicorn" && typeof first === "string" && /^[\w.]+:[\w]+$/u.test(first);
  if (tool === "gunicorn" && typeof first === "string" && /^[\w.]+:[\w]+$/u.test(first)) {
    if (
      command.length !== 4 ||
      !["--bind", "-b"].includes(String(command[2])) ||
      typeof command[3] !== "string"
    )
      return;
    const bind = /^(localhost|[\d.]+|\[[\da-f:]+\]):(\d+)$/iu.exec(command[3]);
    const number = port(bind?.[2]);
    return number && bind?.[1]
      ? { port: number, host: bind[1].replace(/^\[|\]$/gu, "") }
      : undefined;
  }
  const flask = tool === "flask" && first === "run";
  if (!next && !vite && !python && !flask) return;
  const args = command.slice(vite && first !== "preview" ? 1 : 2);
  const allowed = next
    ? ["--port", "-p", "--hostname", "-H"]
    : vite
      ? ["--port", "--host", "--strictPort"]
      : ["--port", "--host"];
  const flags = new Map<string, unknown>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (typeof key !== "string" || !allowed.includes(key) || flags.has(key)) return;
    if (key === "--strictPort") {
      flags.set(key, true);
      i--;
    } else flags.set(key, args[i + 1]);
  }
  const number = port(flags.get("--port") ?? flags.get("-p"));
  const host = flags.get("--host") ?? flags.get("--hostname") ?? flags.get("-H");
  if (
    !number ||
    (vite && !flags.has("--strictPort")) ||
    (host !== undefined && typeof host !== "string")
  )
    return;
  return {
    port: number,
    ...(typeof host === "string" ? { host } : python || flask ? { host: "127.0.0.1" } : {}),
  };
}

function pythonListener(text: string): Listener | undefined {
  const lines = text.split(/\r?\n/u);
  const statements = new Map<number, string[]>();
  for (const { token, line } of pythonTokens(text)) {
    const tokens = statements.get(line) ?? [];
    tokens.push(token);
    statements.set(line, tokens);
  }
  const top = [...statements].filter(([line]) => /^\S/u.test(lines[line - 1] ?? ""));
  const flask = top.some(([, tokens]) => tokens.join(" ") === "from flask import Flask");
  const uvicorn =
    top.some(([, tokens]) => tokens.join(" ") === "import uvicorn") &&
    top.some(([, tokens]) => tokens.join(" ") === "from fastapi import FastAPI");
  if (!flask && !uvicorn) return;
  const app = top.flatMap(
    ([, tokens]) =>
      /^([A-Za-z_]\w*) = (?:Flask \( __name__ \)|FastAPI \( \))$/u.exec(tokens.join(" "))?.[1] ??
      [],
  );
  if (app.length !== 1) return;
  const guard = top.findIndex(([, tokens]) =>
    /^if __name__ = = ['"]__main__['"] :$/u.test(tokens.join(" ")),
  );
  if (guard < 0) return;
  const start = top[guard]![0];
  const end = top[guard + 1]?.[0] ?? lines.length + 1;
  const body = [...statements].filter(([line]) => start < line && line < end);
  if (body.length !== 1) return;
  const call = body[0]![1].join("");
  const prefix = flask ? app[0] + ".run(" : "uvicorn.run(" + app[0] + ",";
  if (!call.startsWith(prefix) || !call.endsWith(")")) return;
  const settings = call.slice(prefix.length, -1).split(",").filter(Boolean);
  const options = new Map<string, string>();
  for (const setting of settings) {
    const match = /^(port|host)=(\d+|['"][\w.:]+['"])$/u.exec(setting);
    if (!match?.[1] || !match[2] || options.has(match[1])) return;
    options.set(match[1], match[2]);
  }
  const number = port(options.get("port") ?? (flask ? "5000" : "8000"));
  const host = options.get("host");
  return number ? { port: number, host: host?.slice(1, -1) ?? "127.0.0.1" } : undefined;
}

async function viteConfigListener(ctx: DiagnosticContext, root: string, preview: boolean) {
  const file = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"]
    .map((name) => posix.join(root, name))
    .find((name) => ctx.entries.has(name));
  if (!file) return;
  const text = await ctx.text(file);
  if (text === undefined) return;
  const { ts, source } = await sourceSyntax(ctx, file, text);
  const config = source.statements.find(ts.isExportAssignment)?.expression;
  const raw =
    config &&
    ts.isCallExpression(config) &&
    ts.isIdentifier(config.expression) &&
    config.expression.text === "defineConfig"
      ? config.arguments[0]
      : config;
  const property = (object: TS.Expression | undefined, key: string) => {
    if (
      !object ||
      !ts.isObjectLiteralExpression(object) ||
      object.properties.some(
        (item) => !ts.isPropertyAssignment(item) || ts.isComputedPropertyName(item.name),
      )
    )
      return;
    return object.properties.find(
      (item): item is TS.PropertyAssignment =>
        ts.isPropertyAssignment(item) &&
        (ts.isIdentifier(item.name) || ts.isStringLiteral(item.name)) &&
        item.name.text === key,
    )?.initializer;
  };
  const section = property(raw, preview ? "preview" : "server");
  const number = property(section, "port");
  const strict = property(section, "strictPort");
  const host = property(section, "host");
  const selected = number && ts.isNumericLiteral(number) && port(number.text);
  if (!selected || strict?.kind !== ts.SyntaxKind.TrueKeyword) return;
  const address =
    host === undefined || host.kind === ts.SyntaxKind.FalseKeyword
      ? "localhost"
      : host.kind === ts.SyntaxKind.TrueKeyword
        ? "0.0.0.0"
        : ts.isStringLiteral(host)
          ? host.text
          : undefined;
  if (!address) return;
  return { listener: { port: selected, host: address }, file };
}

export async function resolveListener(
  ctx: DiagnosticContext,
  file: string,
  config: Record<string, unknown>,
  overlays: readonly string[] = [],
) {
  if (config["build"] === undefined) return;
  const build = record(config["build"]);
  const root = literalPath(
    posix.dirname(file),
    typeof config["build"] === "string" ? config["build"] : (build["context"] ?? "."),
  );
  const dockerfile = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
  const docker = dockerfile ? ctx.parsed.dockerfile.get(dockerfile) : undefined;
  const runtime = docker && dockerRuntime(docker, config["build"]);
  if (!root || !dockerfile || !runtime || config["volumes"] !== undefined) return;
  const entrypoint = config["entrypoint"] ?? runtime.entrypoint;
  const args = config["command"] ?? (config["entrypoint"] === undefined ? runtime.command : []);
  if (
    (entrypoint !== undefined &&
      (!Array.isArray(entrypoint) || !entrypoint.every((part) => typeof part === "string"))) ||
    !Array.isArray(args) ||
    !args.every((part) => typeof part === "string")
  )
    return;
  let command: string[] = [...(entrypoint ?? []), ...args];
  const workdir = config["working_dir"] ?? runtime.workdir;
  if (workdir !== undefined && (typeof workdir !== "string" || !/^\/[\w./-]+$/u.test(workdir)))
    return;
  const copiedPath = (path: string) => {
    if (!workdir || !runtime.workdir || !runtime.copiedRoot || !/^[\w./-]+$/u.test(path)) return;
    const container = posix.resolve(workdir, path);
    const relative = posix.relative(runtime.workdir, container);
    if (relative === ".." || relative.startsWith("../")) return;
    return literalPath(root, relative || ".");
  };
  const applicationRoot = copiedPath(".") ?? root;
  const manifest = posix.join(applicationRoot, "package.json");
  let startupManifest: string | undefined;
  if (
    command[0] === "npm" &&
    ((command.length === 2 && command[1] === "start") ||
      (command.length === 3 && command[1] === "run" && /^[-\w:]+$/u.test(command[2] ?? "")))
  ) {
    if (!copiedPath(".")) return;
    const scriptName = command[2] ?? "start";
    const script = record(record(ctx.parsed.json.get(manifest))["scripts"])[scriptName];
    if (typeof script !== "string" || !/^[\w. :/-]+$/u.test(script)) return;
    command = script.trim().split(/\s+/u);
    startupManifest = manifest;
  }
  let listener = commandListener(command);
  const evidence = [
    { file: dockerfile, detail: "This Dockerfile is selected by the Compose service." },
    ...overlays.map((overlay) => ({
      file: overlay,
      detail: "This explicitly selected overlay contributes to the effective Compose project.",
    })),
  ];
  if (startupManifest)
    evidence.push({
      file: startupManifest,
      detail: "The selected npm script contains a literal startup command.",
    });
  if (
    !listener &&
    command[0] === "vite" &&
    (command.length === 1 || (command.length === 2 && command[1] === "preview")) &&
    copiedPath(".") &&
    !ctx.entries.has(posix.join(root, ".dockerignore")) &&
    !ctx.entries.has(dockerfile + ".dockerignore")
  ) {
    const configListener = await viteConfigListener(ctx, applicationRoot, command[1] === "preview");
    if (configListener) {
      listener = configListener.listener;
      evidence.unshift({
        file: configListener.file,
        detail: "The selected Vite configuration establishes a strict static listener.",
      });
    }
  }
  const python = /^(?:python|python3)$/u.test(command[0] ?? "");
  if ((command[0] === "node" || python) && command.length === 2) {
    const entry = command[1] && copiedPath(command[1]);
    if (
      !entry ||
      !(python ? /\.py$/u : /\.[cm]?js$/u).test(entry) ||
      (root !== "." && !entry.startsWith(root + "/")) ||
      !runtime.copiedRoot ||
      ctx.entries.has(posix.join(root, ".dockerignore")) ||
      ctx.entries.has(dockerfile + ".dockerignore")
    ) {
      return undefined;
    }
    const text = await ctx.text(entry);
    if (text === undefined) {
      return undefined;
    }
    if (python) listener = pythonListener(text);
    else {
      const { ts, source } = await sourceSyntax(ctx, entry, text);
      listener = nodeListener(ts, source);
    }
    evidence.unshift({
      file: entry,
      detail: "The selected startup module declares a supported application listener.",
    });
  }
  if (listener?.environment) {
    const values = config["environment"];
    const name = listener.environment;
    const inline = Array.isArray(values)
      ? values
          .filter((item): item is string => typeof item === "string" && item.startsWith(name + "="))
          .at(-1)
          ?.slice(name.length + 1)
      : record(values)[name];
    const override =
      inline !== undefined ||
      Object.hasOwn(record(values), name) ||
      config["env_file"] !== undefined
        ? port(inline)
        : runtime.environment.get(name);
    if (!override) {
      return undefined;
    }
    listener = { ...listener, port: override };
  }
  if (!listener) {
    return undefined;
  }
  return { listener, root: applicationRoot, evidence };
}

export const applicationNetworkRule: DiagnosticRule = {
  id: "NET-002",
  title: "Compose networking conflicts with the selected application listener",
  description:
    "Compare literal published TCP targets with the selected application startup listener.",
  category: "network",
  severity: "warning",
  technologies: [
    "Docker Compose",
    "Node.js",
    "Express",
    "Next.js",
    "Vite",
    "Uvicorn",
    "Gunicorn",
    "Flask",
  ],
  impact: "A published endpoint may not reach the application listener.",
  recommendation:
    "Match the container-side port to the startup listener and choose a binding address appropriate for the deployment.",
  applies: (ctx) =>
    !!ctx.composeSelection ||
    [...ctx.compose.values()].some(({ services }) =>
      Object.values(services).some((service) => {
        const config = record(service);
        return (
          (config["build"] !== undefined || config["network_mode"] === "host") &&
          publishedTargets(config["ports"]).length > 0
        );
      }),
    ),
  evaluate: async (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    const selected = [...ctx.compose].map(([file, compose]) => ({
      file,
      services: compose.services,
      overlays: ctx.composeSelection?.files.slice(1) ?? [],
    }));
    if (ctx.composeSelection && !selected.length)
      return {
        observations,
        incomplete: true,
        reasonCode: "unsupported-syntax",
        reason: "The selected Compose files could not be merged within supported static semantics.",
      };
    const declarations = new Map<string, number>();
    if (!ctx.composeSelection)
      for (const { services } of selected)
        for (const name of Object.keys(services))
          declarations.set(name, (declarations.get(name) ?? 0) + 1);
    for (const { file, services, overlays } of selected)
      for (const [service, raw] of Object.entries(services)) {
        ctx.scan.cancellationToken.throwIfCancelled();
        const config = record(raw);
        const targets = [...new Set(publishedTargets(config["ports"]))];
        if (
          !targets.length ||
          !ctx.includes(file) ||
          (config["build"] === undefined && config["network_mode"] !== "host")
        )
          continue;
        if ((declarations.get(service) ?? 0) > 1 || Object.hasOwn(config, "extends")) {
          incomplete = true;
          continue;
        }
        const active = serviceActivation(config, ctx.composeSelection?.profiles);
        if (active === "unknown") {
          incomplete = true;
          continue;
        }
        if (active === "inactive") continue;
        if (config["network_mode"] === "host") {
          observations.push({
            file,
            service,
            key: "host-network",
            potential: true,
            detail:
              "Host networking bypasses Compose port publishing. The effective listener uses the host network directly.",
          });
          continue;
        }
        if (["network_mode", "volumes"].some((key) => Object.hasOwn(config, key))) {
          incomplete = true;
          continue;
        }
        const resolved = await resolveListener(ctx, file, config, overlays);
        if (!resolved) {
          incomplete = true;
          continue;
        }
        const { listener, root, evidence } = resolved;
        const graph = ctx.relationships;
        const owner = ctx.owner(posix.join(root, "package.json"));
        const component = graph.component(
          "application-listener",
          evidence[0]!.file,
          String(listener.port),
          owner,
        );
        const destination = graph.component("compose-service", file, service, owner);
        const loopback = /^(?:localhost|::1|127(?:\.\d{1,3}){3})$/iu.test(listener.host ?? "");
        const mismatch = targets.length === 1 && targets[0] !== listener.port;
        if (component && destination)
          graph.relate(
            "publishes-listener",
            destination,
            component,
            loopback || mismatch ? "contradictory" : "resolved",
            loopback || mismatch ? "incompatible" : "observed",
            "ports",
          );
        if (!loopback && !mismatch) continue;
        observations.push({
          file,
          service,
          applicationFile: posix.join(root, "package.json"),
          key: loopback ? "loopback" : "target-port",
          potential: true,
          evidence,
          detail: loopback
            ? "The selected application binds only to loopback inside the container."
            : "The published mapping targets a different container port from the selected application listener.",
        });
      }
    return incomplete
      ? {
          observations,
          incomplete: true,
          reasonCode: "unsupported-syntax",
          reason:
            "The effective Compose deployment or application listener could not be established for some published mappings.",
        }
      : observations;
  },
};
