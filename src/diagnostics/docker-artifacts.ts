import { serviceActivation } from "./compose-selection.js";
import { matchesGlob, posix } from "node:path";
import type { DiagnosticContext } from "./context.js";
import { literalPath, record } from "./context.js";
import type { DiagnosticRule, Observation } from "./rules.js";

interface Stage {
  files: Map<string, string>;
  directories: Array<{ source: string; target: string }>;
  workdir: string;
  opaque: boolean;
  cmd?: string[];
  localCmd?: true;
  entrypoint?: string[];
}

const pathToken = /^[\w./-]+$/u;

function argv(value: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) return parsed;
  } catch {
    // Shell form can run arbitrary code.
  }
}

function containerPath(workdir: string, file: string) {
  return posix.resolve(workdir, file);
}

async function ignoreMatcher(ctx: DiagnosticContext, context: string, file: string) {
  const specific = file + ".dockerignore";
  const common = posix.join(context, ".dockerignore");
  const selected = [specific, common].find((path) => ctx.entries.has(path));
  if (!selected) return { excludes: () => false };
  const content = await ctx.text(selected);
  if (content === undefined) return;
  const patterns = content
    .split(/\r?\n/u)
    .filter((line) => !line.startsWith("#"))
    .map((line) => line.trim())
    .filter((line) => line && line !== ".")
    .map((line) => ({
      negated: line.startsWith("!"),
      pattern: posix.normalize(line.replace(/^!?\/?/u, "").replace(/\/$/u, "")),
    }));
  if (
    patterns.length > 128 ||
    patterns.some(({ pattern }) => !/^[\w.*?/-]{1,128}$/u.test(pattern) || pattern.startsWith(".."))
  )
    return;
  return {
    file: selected,
    excludes(path: string) {
      const segments = path.split("/");
      let ignored = false;
      for (const { pattern, negated } of patterns)
        if (
          segments.some((_part, index) =>
            matchesGlob(segments.slice(0, index + 1).join("/"), pattern),
          )
        )
          ignored = !negated;
      return ignored;
    },
  };
}

async function inspect(
  ctx: DiagnosticContext,
  file: string,
  root: string,
  requested?: string,
  override?: string[],
  entryOverride?: string[],
  workingOverride?: string,
) {
  const docker = ctx.parsed.dockerfile.get(file);
  if (!docker || docker.parseErrors.length || docker.instructions.length > 512)
    return { findings: [], incomplete: true };
  const ignores = await ignoreMatcher(ctx, root, file);
  if (!ignores) return { findings: [], incomplete: true };
  const graph = ctx.relationships;
  const owner = ctx.owner(file);
  const named = new Map<string, Stage>();
  const findings: Observation[] = [];
  let stage: Stage | undefined;
  let index = 0;
  let incomplete = false;
  let selected = !requested;
  for (const { instruction, value, line } of docker.instructions) {
    ctx.scan.cancellationToken.throwIfCancelled();
    if (instruction === "FROM") {
      if (requested && selected) break;
      const parsed = /^([\w.:/@-]+)(?:\s+AS\s+([\w.-]+))?$/iu.exec(value);
      const image = parsed?.[1]?.toLowerCase();
      const parent = image ? named.get(image) : undefined;
      stage = parent
        ? { ...parent, files: new Map(parent.files), directories: [...parent.directories] }
        : { files: new Map(), directories: [], workdir: "/", opaque: image !== "scratch" };
      delete stage.localCmd;
      named.set(String(index++), stage);
      const alias = parsed?.[2]?.toLowerCase();
      if (alias) named.set(alias, stage);
      if (requested && alias === requested.toLowerCase()) selected = true;
      continue;
    }
    if (!stage) continue;
    if (instruction === "WORKDIR") {
      if (pathToken.test(value)) stage.workdir = containerPath(stage.workdir, value);
      else stage.opaque = true;
    } else if (instruction === "CMD" || instruction === "ENTRYPOINT") {
      const command = argv(value);
      if (!command) stage.opaque = true;
      else if (instruction === "CMD") {
        stage.cmd = command;
        stage.localCmd = true;
      } else {
        stage.entrypoint = command;
        if (!stage.localCmd) delete stage.cmd;
      }
    } else if (instruction === "COPY" || instruction === "ADD") {
      const from = /^--from=([\w.-]+)\s+/u.exec(value);
      const raw = from ? value.slice(from[0].length) : value;
      const args = raw.startsWith("[") ? argv(raw) : raw.split(/\s+/u);
      const [source, destination] = args ?? [];
      if (
        instruction === "ADD" ||
        args?.length !== 2 ||
        !source ||
        !destination ||
        !pathToken.test(source) ||
        !pathToken.test(destination)
      ) {
        stage.opaque = true;
        continue;
      }
      const upstream = from?.[1] ? named.get(from[1].toLowerCase()) : undefined;
      const candidate = !from && literalPath(root, source.replace(/^\/+/, ""));
      const local =
        candidate && (root === "." || candidate.startsWith(root + "/")) ? candidate : undefined;
      if (
        local &&
        (local === root || ctx.entries.get(local)?.isDirectory) &&
        !ignores.excludes(posix.relative(root, local))
      ) {
        stage.directories.push({
          source: local,
          target: containerPath(stage.workdir, destination),
        });
        continue;
      }
      const path = upstream && containerPath("/", source);
      const known = path
        ? upstream?.files.get(path)
        : local && ctx.entries.get(local)?.isDirectory === false
          ? local
          : undefined;
      const excluded = local && ignores.excludes(posix.relative(root, local));
      if (excluded && ignores.file) {
        findings.push({
          file,
          line,
          key: "ignore:" + line,
          potential: true,
          detail: "A literal Docker copy source is excluded by the effective Docker ignore file.",
          evidence: [
            {
              file: ignores.file,
              detail: "This ignore file excludes the selected build-context source.",
            },
          ],
        });
        stage.opaque = true;
        continue;
      }
      if (!known) {
        stage.opaque = true;
        incomplete = true;
        continue;
      }
      const target = containerPath(
        stage.workdir,
        destination.endsWith("/") ? posix.join(destination, posix.basename(source)) : destination,
      );
      stage.files.set(target, known);
      const input = graph.component("docker-artifact", known, from ? source : "context", owner);
      const output = graph.component("docker-artifact", file, String(index) + ":" + target, owner);
      if (input && output)
        graph.relate("copies-artifact", output, input, "resolved", "observed", instruction);
    } else if (["RUN", "ONBUILD", "SHELL", "VOLUME"].includes(instruction)) {
      stage.opaque = true;
    }
  }
  if (!selected || !stage) return { findings, incomplete: true };
  const command = [
    ...(entryOverride ?? stage.entrypoint ?? []),
    ...(override ?? (entryOverride === undefined ? stage.cmd : []) ?? []),
  ];
  const [runtime, startup] = command;
  if (
    runtime &&
    startup &&
    /^(?:node|python[23]?)$/u.test(runtime) &&
    pathToken.test(startup) &&
    !startup.startsWith("-") &&
    /\.(?:[cm]?js|py)$/u.test(startup)
  ) {
    const expected = containerPath(workingOverride ?? stage.workdir, startup);
    const present =
      stage.files.has(expected) ||
      stage.directories.some(({ source, target }) => {
        const relative = posix.relative(target, expected);
        if (!relative || relative === ".." || relative.startsWith("../")) return false;
        const candidate = posix.join(source, relative);
        return (
          ctx.entries.get(candidate)?.isDirectory === false &&
          !ignores.excludes(posix.relative(root, candidate))
        );
      });
    if (!present && !stage.opaque && !stage.directories.length && !findings.length)
      findings.push({
        file,
        key: "startup:" + expected,
        potential: true,
        detail: "The selected image startup file does not appear in the traced stage artifacts.",
      });
    if ((stage.opaque || stage.directories.length) && !findings.length && !present)
      incomplete = true;
  }
  return { findings, incomplete };
}

export const dockerArtifactRule: DiagnosticRule = {
  id: "DOCK-006",
  title: "Docker artifact is absent from its selected build or startup context",
  description:
    "Trace supported literal copies and startup commands through local Docker build stages.",
  category: "docker",
  severity: "warning",
  technologies: ["Docker", "Docker Compose"],
  impact:
    "An excluded source can break the build, or an omitted startup artifact can break image startup.",
  recommendation: "Check the effective ignore file, copy destinations and selected startup stage.",
  applies: (ctx) => ctx.parsed.dockerfile.size > 0,
  evaluate: async (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    const composed = new Set<string>();
    for (const [composeFile, compose] of ctx.compose) {
      if (!ctx.includes(composeFile)) continue;
      for (const [service, raw] of Object.entries(compose.services)) {
        const config = record(raw);
        const build = record(config["build"]);
        const context =
          typeof config["build"] === "string"
            ? config["build"]
            : config["build"] === undefined
              ? undefined
              : (build["context"] ?? ".");
        const root = literalPath(posix.dirname(composeFile), context);
        if (!root) continue;
        const file = literalPath(root, build["dockerfile"] ?? "Dockerfile");
        if (!file || !ctx.parsed.dockerfile.has(file)) continue;
        composed.add(file);
        const state = serviceActivation(config, ctx.composeSelection?.profiles);
        if (state === "inactive") continue;
        const entrypoint = config["entrypoint"];
        const workdir = config["working_dir"];
        if (
          state === "unknown" ||
          ["extends", "volumes"].some((key) => Object.hasOwn(config, key)) ||
          (workdir !== undefined &&
            (typeof workdir !== "string" || !/^\/[\w./-]+$/u.test(workdir))) ||
          (entrypoint !== undefined &&
            (!Array.isArray(entrypoint) ||
              entrypoint.length !== 1 ||
              !["node", "python", "python3"].includes(entrypoint[0])))
        ) {
          incomplete = true;
          continue;
        }
        const target = build["target"];
        const command = config["command"];
        if (
          (target !== undefined && (typeof target !== "string" || !/^[\w.-]+$/u.test(target))) ||
          (command !== undefined &&
            (!Array.isArray(command) || !command.every((arg) => typeof arg === "string")))
        ) {
          incomplete = true;
          continue;
        }
        const result = await inspect(
          ctx,
          file,
          root,
          target as string | undefined,
          command as string[] | undefined,
          entrypoint as string[] | undefined,
          typeof workdir === "string" ? workdir : undefined,
        );
        observations.push(
          ...result.findings.map((finding) => ({
            ...finding,
            service,
            applicationFile: posix.join(root, "package.json"),
            key: composeFile + ":" + finding.key,
            evidence: [
              ...(finding.evidence ?? []),
              {
                file: composeFile,
                detail: "The service selects this build context and startup stage.",
              },
            ],
          })),
        );
        incomplete ||= result.incomplete;
      }
    }
    for (const file of ctx.parsed.dockerfile.keys()) {
      if (composed.has(file) || file.endsWith(".dockerignore") || !ctx.includes(file)) continue;
      const result = await inspect(ctx, file, posix.dirname(file));
      observations.push(...result.findings);
      incomplete ||= result.incomplete;
    }
    return incomplete
      ? {
          observations,
          incomplete: true,
          reasonCode: "unsupported-syntax",
          reason:
            "Some Docker artifact provenance depends on unsupported or unavailable build behavior.",
        }
      : observations;
  },
};
