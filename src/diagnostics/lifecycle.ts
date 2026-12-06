import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { serviceActivation } from "./compose-selection.js";
import { dockerRuntime } from "./docker-runtime.js";
import type { Observation } from "./rules.js";

export interface Launch {
  file: string;
  root: string;
  command: unknown;
  slot: string;
  service?: string;
}

export function words(command: unknown): string[] | undefined {
  if (
    Array.isArray(command) &&
    command.length <= 24 &&
    command.every((x) => typeof x === "string" && /^[\w./:@=()+*-]+$/u.test(x))
  )
    return command;
  if (typeof command === "string" && command.length <= 768 && /^[\w ./\t:@=()+*-]+$/u.test(command))
    return command.trim().split(/\s+/u);
}

export function expandScript(command: unknown, scripts: Record<string, unknown>) {
  let tokens = words(command);
  const visited = new Set<string>();
  while (
    tokens &&
    ["npm", "pnpm", "yarn", "bun"].includes(tokens[0] ?? "") &&
    ((tokens.length === 3 && tokens[1] === "run") || (tokens.length === 2 && tokens[1] === "start"))
  ) {
    const name = tokens.at(-1)!;
    if (
      visited.size >= 6 ||
      visited.has(name) ||
      Object.hasOwn(scripts, "pre" + name) ||
      Object.hasOwn(scripts, "post" + name)
    )
      return;
    visited.add(name);
    tokens = words(scripts[name]);
  }
  return tokens;
}

export function platformTargets(ctx: DiagnosticContext) {
  const result: Array<{
    file: string;
    root: string;
    config: Record<string, unknown>;
    slot: string;
  }> = [];
  const add = (file: string, raw: unknown, slot = "platform") => {
    const config = record(raw);
    const root = literalPath(
      posix.dirname(file),
      config["rootDir"] ?? config["base"] ?? config["rootDirectory"] ?? ".",
    );
    if (root && ctx.includes(file)) result.push({ file, root, config, slot });
  };
  for (const [file, raw] of ctx.parsed.json)
    if (/^(?:vercel|railway)\.json$/u.test(posix.basename(file))) add(file, raw);
  for (const [file, raw] of ctx.parsed.yaml) {
    if (!/^render\.ya?ml$/u.test(posix.basename(file))) continue;
    const services = record(raw)["services"];
    if (Array.isArray(services))
      services.forEach((service, index) => add(file, service, String(index)));
  }
  for (const [file, raw] of ctx.parsed.toml) {
    if (posix.basename(file) === "netlify.toml") add(file, record(raw)["build"]);
    if (posix.basename(file) === "nixpacks.toml") add(file, raw);
  }
  return result;
}

export async function startupTargets(ctx: DiagnosticContext) {
  const launches: Launch[] = [];
  for (const { file, root, config, slot } of platformTargets(ctx)) {
    const command =
      config["startCommand"] ??
      record(config["deploy"])["startCommand"] ??
      record(config["start"])["cmd"];
    if (command !== undefined) launches.push({ file, root, command, slot });
  }
  for (const file of ctx.entries.keys()) {
    if (posix.basename(file) !== "Procfile" || !ctx.includes(file)) continue;
    const text = await ctx.text(file);
    for (const [index, line] of (text?.split(/\r?\n/u) ?? []).entries()) {
      const match = /^(?:web|worker):\s*(\S.*)$/u.exec(line);
      if (match)
        launches.push({ file, root: posix.dirname(file), command: match[1], slot: String(index) });
    }
  }
  const selected = new Set<string>();
  for (const [file, compose] of ctx.compose) {
    if (!ctx.includes(file)) continue;
    for (const [service, raw] of Object.entries(compose.services)) {
      const config = record(raw);
      const build = record(config["build"]);
      if (config["build"] === undefined || build["dockerfile_inline"] || config["extends"])
        continue;
      const root = literalPath(
        posix.dirname(file),
        typeof config["build"] === "string" ? config["build"] : (build["context"] ?? "."),
      );
      const path = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
      if (path) selected.add(path);
      if (
        !root ||
        !path ||
        config["volumes"] ||
        config["working_dir"] ||
        config["entrypoint"] ||
        serviceActivation(config, ctx.composeSelection?.profiles) !== "active"
      )
        continue;
      const docker = ctx.parsed.dockerfile.get(path);
      const runtime = docker && dockerRuntime(docker, build);
      const command = config["command"] ?? runtime?.command;
      if (
        command &&
        !runtime?.entrypoint &&
        (config["command"] !== undefined || runtime?.copiedRoot)
      )
        launches.push({ file, root, command, slot: "compose", service });
    }
  }
  for (const [file, docker] of ctx.parsed.dockerfile) {
    if (selected.has(file) || !ctx.includes(file)) continue;
    const root = posix.dirname(file);
    const runtime = dockerRuntime(docker, {});
    // An adjacent Python project identifies the intended module namespace even when
    // the container may obtain modules from a layer outside the inspected context.
    if (
      runtime?.command &&
      !runtime.entrypoint &&
      (runtime.copiedRoot || ctx.parsed.toml.has(posix.join(root, "pyproject.toml")))
    )
      launches.push({ file, root, command: runtime.command, slot: "docker" });
  }
  return launches;
}

export function lifecycleEdge(
  ctx: DiagnosticContext,
  file: string,
  slot: string,
  target: string,
  kind: "startup-entry" | "expects-artifact" | "installs-dependencies" | "runtime-dependency",
  state: "resolved" | "inferred" | "contradictory",
) {
  const left = ctx.relationships.component("deployment-command", file, slot, ctx.owner(file));
  const right = ctx.relationships.component(
    kind === "expects-artifact" ? "build-artifact" : "source",
    target,
    kind,
    ctx.owner(target),
  );
  if (left && right)
    ctx.relationships.relate(
      kind,
      left,
      right,
      state,
      state === "contradictory" ? "incompatible" : "observed",
      kind,
    );
}

export function assessment(observations: Observation[], incomplete: boolean) {
  return incomplete
    ? {
        observations,
        incomplete: true as const,
        reasonCode: "unsupported-syntax" as const,
        reason: "Some declared lifecycle settings could not be resolved statically.",
      }
    : observations;
}
