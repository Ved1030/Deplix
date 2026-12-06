import { posix } from "node:path";
import { dockerfileInstructions } from "../scanner/parsers/index.js";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { environmentMapping } from "./environment.js";
import { serviceActivation } from "./compose-selection.js";
import { dockerRuntime } from "./docker-runtime.js";

interface Install {
  command: string;
  line: number;
  stage: number;
  venv: string;
}
interface Stage {
  env: Map<string, string>;
  installs: Map<string, Install>;
  venvs: Set<string>;
  copies: Map<string, string>;
  cwd: string;
  copied: boolean;
}
export interface WorkerDocker {
  docker: string;
  stage: number;
  env: Map<string, string>;
  installs: Map<string, Install>;
  service?: string;
}
export interface WorkerTarget {
  file: string;
  root: string;
  config: Record<string, unknown>;
  slot: string;
  image?: WorkerDocker;
}

export async function dockerWorkerTargets(ctx: DiagnosticContext) {
  const targets: WorkerTarget[] = [];
  const selected = new Set<string>();
  let incomplete = false;
  async function inspect(
    docker: string,
    root: string,
    file: string,
    config: Record<string, unknown>,
    service?: string,
  ) {
    const content = await ctx.text(docker);
    if (content === undefined) {
      incomplete = true;
      return;
    }
    if (!/\s-m\s+venv\s/u.test(content)) return;
    const parsed = dockerfileInstructions(content, true),
      build = record(config["build"]);
    const runtime = dockerRuntime(parsed, build);
    if (
      !runtime ||
      config["volumes"] ||
      config["working_dir"] ||
      config["env_file"] ||
      config["extends"] ||
      config["entrypoint"] ||
      runtime.entrypoint
    ) {
      incomplete = true;
      return;
    }
    const stages = new Map<string, Stage>();
    let current: Stage | undefined,
      index = 0;
    for (const stage of parsed.stages) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const parent = stages.get(stage.baseImage);
      current = {
        env: new Map(parent?.env),
        installs: new Map(parent?.installs),
        venvs: new Set(parent?.venvs),
        copies: new Map(parent?.copies),
        cwd: parent?.cwd ?? "",
        copied: parent?.copied ?? false,
      };
      for (const { instruction, value, line } of stage.instructions) {
        if (instruction === "WORKDIR") {
          current.cwd = /^\/[\w./-]+$/u.test(value) ? value : "";
          current.copied = false;
        }
        if (instruction === "ENV") {
          for (const item of value.split(/\s+/u)) {
            const eq = item.indexOf("=");
            if (eq < 1) {
              current.env.clear();
              break;
            }
            const key = item.slice(0, eq),
              val = item
                .slice(eq + 1)
                .replace(/^"(.*)"$/u, "$1")
                .replace(
                  /\$\{VIRTUAL_ENV\}|\$VIRTUAL_ENV\b/gu,
                  (token) => current?.env.get("VIRTUAL_ENV") ?? token,
                );
            if (
              /^\/[\w./-]+$/u.test(val) ||
              (key === "PATH" && /^\/[\w./-]+:\$\{?PATH\}?$/u.test(val))
            )
              current.env.set(key, val);
            else current.env.delete(key);
          }
        }
        if (instruction === "COPY") {
          const [src, dest, more] = value.split(/\s+/u);
          if (more && !src?.startsWith("--from=")) continue;
          if (src === "." && (dest === "." || dest === "./")) current.copied = true;
          else if (
            src &&
            dest &&
            /^[\w./-]+$/u.test(src) &&
            /^[\w./-]+$/u.test(dest) &&
            current.cwd
          ) {
            const target = posix.resolve(current.cwd, dest);
            current.copies.set(
              dest === "." || dest.endsWith("/") ? posix.join(target, posix.basename(src)) : target,
              src,
            );
          } else {
            const match = /^--from=([\w.-]+)\s+(\/[\w./-]+)\s+(\/[\w./-]+)$/u.exec(value);
            const previous = match && stages.get(match[1]!);
            if (match && previous && match[2] === match[3] && previous.venvs.has(match[2]!)) {
              const venv = match[2]!;
              current.venvs.add(venv);
              const install = previous.installs.get(venv);
              if (install) current.installs.set(venv, install);
            }
          }
        }
        if (instruction === "RUN")
          for (const cmd of value.split(/\s+&&\s+/u)) {
            const create = /^python(?:3(?:\.\d+)?)? -m venv (\/[\w./-]+)$/u.exec(cmd);
            if (create) {
              current.venvs.add(create[1]!);
              current.installs.delete(create[1]!);
            }
            const install =
              /^(\/[\w./-]+)\/bin\/(?:python3? -m pip|pip3?) install (--no-deps )?-r ([\w./-]+)$/u.exec(
                cmd,
              );
            if (install && current.cwd && current.venvs.has(install[1]!)) {
              const path = posix.resolve(current.cwd, install[3]!);
              const src =
                current.copies.get(path) ??
                (current.copied ? literalPath(".", posix.relative(current.cwd, path)) : undefined);
              if (src)
                current.installs.set(install[1]!, {
                  venv: install[1]!,
                  line,
                  stage: stage.index,
                  command: "pip install " + (install[2] ?? "") + "-r " + src,
                });
            }
            if (/\b(?:rm|mv|uninstall)\s/u.test(cmd)) {
              const removed = /^rm (?:-[rf]+ )?(\/[\w./-]+)(?:\/\*)?$/u.exec(cmd)?.[1];
              for (const path of current.venvs) {
                if (
                  !removed ||
                  path === removed ||
                  path.startsWith(removed + "/") ||
                  removed.startsWith(path + "/")
                ) {
                  current.installs.delete(path);
                  current.venvs.delete(path);
                }
              }
            }
          }
      }
      if (stage.name) stages.set(stage.name, current);
      index = stage.index;
      if (build["target"] && build["target"] === stage.name) break;
    }
    if (!current?.copied || !current.installs.size) {
      incomplete = true;
      return;
    }
    for (const [key, val] of environmentMapping(config["environment"])) {
      if (typeof val === "string" && /^\/[\w./-]+$/u.test(val)) current.env.set(key, val);
      else current.env.delete(key);
    }
    targets.push({
      file,
      root,
      slot: service ?? "docker",
      config: { startCommand: config["command"] ?? runtime.command },
      image: {
        docker,
        stage: index,
        env: current.env,
        installs: current.installs,
        ...(service ? { service } : {}),
      },
    });
  }
  for (const [file, compose] of ctx.compose)
    for (const [service, raw] of Object.entries(compose.services)) {
      const config = record(raw),
        build = record(config["build"]);
      if (!config["build"]) continue;
      const root = literalPath(
        posix.dirname(file),
        typeof config["build"] === "string" ? config["build"] : (build["context"] ?? "."),
      );
      const docker = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
      if (!root || !docker) continue;
      selected.add(docker);
      if (
        ctx.includes(file) &&
        serviceActivation(config, ctx.composeSelection?.profiles) === "active"
      )
        await inspect(docker, root, file, config, service);
    }
  for (const file of ctx.parsed.dockerfile.keys())
    if (ctx.includes(file) && !selected.has(file))
      await inspect(file, posix.dirname(file), file, {});
  return { targets, incomplete };
}
