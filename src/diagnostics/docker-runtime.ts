import { record } from "./context.js";
import type { DockerfileResult } from "../scanner/types/index.js";

interface RuntimeStage {
  workdir?: string;
  copiedRoot: boolean;
  command?: unknown[];
  entrypoint?: unknown[];
  environment: Map<string, number | undefined>;
  args: Map<string, number | undefined>;
}

function exec(value: string): unknown[] | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) return parsed;
  } catch {
    // Shell semantics depend on the selected image.
  }
}

function numeric(value: unknown) {
  const n = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 65535 ? n : undefined;
}

export function dockerRuntime(
  docker: DockerfileResult,
  rawBuild: unknown,
): RuntimeStage | undefined {
  if (docker.parseErrors.length || docker.instructions.length > 512) return;
  const build = record(rawBuild);
  const suppliedArgs = record(build["args"]);
  const stages = new Map<string, RuntimeStage>();
  let current: RuntimeStage | undefined;
  const globalArgs = new Map<string, number | undefined>();
  for (const { instruction, value } of docker.instructions) {
    if (instruction === "FROM") {
      const from = /^([\w./:@-]+)(?:\s+as\s+([\w.-]+))?$/iu.exec(value);
      if (!from?.[1]) return;
      const parent = stages.get(from[1].toLowerCase());
      current = parent
        ? { ...parent, environment: new Map(parent.environment), args: new Map(parent.args) }
        : { copiedRoot: false, environment: new Map(), args: new Map() };
      const name = from[2]?.toLowerCase();
      if (name) {
        if (stages.has(name)) return;
        stages.set(name, current);
      }
    } else if (instruction === "ARG") {
      const declaration = /^([A-Za-z_]\w*)(?:=(\d+))?$/u.exec(value);
      if (!declaration?.[1]) continue;
      const key = declaration[1];
      const prior = current?.args ?? globalArgs;
      prior.set(
        key,
        Object.hasOwn(suppliedArgs, key)
          ? numeric(suppliedArgs[key])
          : declaration[2] !== undefined
            ? numeric(declaration[2])
            : (prior.get(key) ?? globalArgs.get(key)),
      );
    } else if (current) {
      switch (instruction) {
        case "ENV": {
          const declaration = /^([A-Za-z_]\w*)(?:=|\s+)(\d+|\$\{[A-Za-z_]\w*\})$/u.exec(value);
          if (!declaration?.[1] || !declaration[2]) {
            current.environment.clear();
            break;
          }
          const scalar = declaration[2];
          const key = scalar.slice(2, -1);
          const resolved = scalar.startsWith("$")
            ? current.environment.has(key)
              ? current.environment.get(key)
              : current.args.get(key)
            : numeric(scalar);
          current.environment.set(declaration[1], resolved);
          break;
        }
        case "WORKDIR":
          if (!/^\/[\w/-]+$/u.test(value) || value !== current.workdir) current.copiedRoot = false;
          if (/^\/[\w/-]+$/u.test(value)) current.workdir = value;
          else delete current.workdir;
          break;
        case "COPY":
          if (current.workdir && value === ". ./") current.copiedRoot = true;
          break;
        case "CMD": {
          const command = exec(value);
          if (command) current.command = command;
          else delete current.command;
          break;
        }
        case "ENTRYPOINT": {
          const entrypoint = exec(value);
          // Unmodeled entrypoints remain explicit blockers to listener proof.
          current.entrypoint = entrypoint ?? ["<unsupported>"];
          break;
        }
        case "ONBUILD":
        case "RUN":
        case "ADD":
          current.copiedRoot = false;
          break;
      }
    }
  }
  const selected = build["target"];
  return selected === undefined
    ? current
    : typeof selected === "string"
      ? stages.get(selected.toLowerCase())
      : undefined;
}
