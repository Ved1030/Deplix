import { matchesGlob, posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { incompatibleNode } from "./expansion.js";
import { incompatiblePython } from "./python.js";
import { stageSelection } from "./resolution.js";
import type { Component } from "./relationships.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const manifests = (ctx: DiagnosticContext) =>
  [...ctx.parsed.json].filter(([file]) => posix.basename(file) === "package.json");

function workspacePackages(ctx: DiagnosticContext) {
  const manifest = record(ctx.parsed.json.get("package.json"))["workspaces"];
  const pnpm = "pnpm-workspace.yaml";
  const file = ctx.entries.has(pnpm) ? pnpm : "package.json";
  const declared =
    file === pnpm
      ? record(ctx.parsed.yaml.get(pnpm))["packages"]
      : Array.isArray(manifest)
        ? manifest
        : record(manifest)["packages"];
  if (
    !Array.isArray(declared) ||
    !declared.length ||
    !declared.every(
      (pattern: unknown) =>
        typeof pattern === "string" &&
        /^!?[\w./*-]{1,128}$/u.test(pattern) &&
        !/^(?:!?(?:\/|\.\.\/))/u.test(pattern) &&
        (pattern.match(/\*/gu)?.length ?? 0) <= 6,
    )
  )
    return { file, packages: [] };
  const patterns = (declared as string[]).map((raw) => ({
    exclude: raw.startsWith("!"),
    pattern: raw.replace(/^!/u, "").replace(/^\.\//u, "").replace(/\/$/u, ""),
  }));
  return {
    file,
    packages: manifests(ctx).filter(([manifestPath]) => {
      if (manifestPath === "package.json") return false;
      const directory = posix.dirname(manifestPath);
      return (
        patterns.some(({ exclude, pattern }) => !exclude && matchesGlob(directory, pattern)) &&
        !patterns.some(({ exclude, pattern }) => exclude && matchesGlob(directory, pattern))
      );
    }),
  };
}

export const deploymentRules: readonly DiagnosticRule[] = [
  {
    id: "DOCK-005",
    category: "docker",
    title: "Compose selects a Docker build stage that is absent",
    description:
      "Compare a literal Compose build target with declared stage aliases in its local Dockerfile.",
    technologies: ["Docker", "Docker Compose"],
    severity: "warning",
    impact: "The selected service build may fail when resolving its target stage.",
    recommendation:
      "Check the configured build target against stage names in the effective Dockerfile.",
    applies: (ctx) => ctx.parsed.compose.size > 0,
    evaluate: (ctx) =>
      [...ctx.parsed.compose].flatMap(([file, compose]) =>
        Object.entries(compose.services).flatMap(([service, raw]) => {
          const config = record(raw);
          const build = record(config["build"]);
          const target = build["target"];
          if (
            typeof target !== "string" ||
            !/^[\w.-]+$/u.test(target) ||
            config["extends"] ||
            build["dockerfile_inline"]
          )
            return [];
          const root = literalPath(posix.dirname(file), build["context"] ?? ".");
          const dockerfile = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
          if (!dockerfile) return [];
          const link = stageSelection(ctx, file, service, dockerfile, target);
          if (link?.reason !== "missing-target" || !link.target) return [];
          return [
            {
              file,
              service,
              potential: true,
              detail:
                "The literal Compose target does not match any declared stage alias in the selected Dockerfile.",
              evidence: [
                {
                  file: link.target.file,
                  detail: "The parsed FROM instructions define the available named stages.",
                },
              ],
            },
          ];
        }),
      ),
  },
  {
    id: "ENV-003",
    category: "environment",
    title: "Compose supplies a similar name for an explicitly required application variable",
    description:
      "Match an exact missing-value guard in a local Node entry module to the explicitly configured Compose command and environment mapping.",
    technologies: ["Node.js", "Docker Compose"],
    severity: "warning",
    impact:
      "The application may stop at startup if no external source supplies the required variable.",
    recommendation:
      "Compare the guarded variable with the Compose mapping and verify effective runtime provisioning.",
    applies: (ctx) => ctx.parsed.compose.size > 0,
    evaluate: async (ctx) => {
      const findings: Observation[] = [];
      for (const [file, compose] of ctx.parsed.compose) {
        for (const [service, raw] of Object.entries(compose.services)) {
          const config = record(raw);
          if (
            ["env_file", "entrypoint", "extends", "volumes"].some((key) =>
              Object.hasOwn(config, key),
            )
          )
            continue;
          const build = config["build"];
          const command = config["command"];
          if (
            typeof build !== "string" ||
            !Array.isArray(command) ||
            command.length !== 2 ||
            command[0] !== "node" ||
            typeof command[1] !== "string" ||
            !/^\.\/[\w/-]+\.mjs$/u.test(command[1])
          )
            continue;
          const root = literalPath(posix.dirname(file), build);
          if (!root) continue;
          const entry = literalPath(root, command[1]);
          if (!entry) continue;
          const dockerfile = posix.join(root, "Dockerfile");
          const docker = ctx.parsed.dockerfile.get(dockerfile);
          if (
            !docker ||
            docker.parseErrors.length ||
            docker.stages.length !== 1 ||
            !docker.instructions.some(
              ({ instruction, value }) => instruction === "WORKDIR" && /^\/[\w/-]+$/u.test(value),
            ) ||
            docker.instructions.some(({ instruction }) =>
              ["ENV", "ENTRYPOINT", "ONBUILD", "RUN", "ADD"].includes(instruction),
            ) ||
            !docker.instructions.some(
              ({ instruction, value }) => instruction === "COPY" && value === ". ./",
            )
          )
            continue;
          const text = await ctx.text(entry);
          if (text === undefined) continue;
          const names = Object.keys(record(config["environment"]));
          for (const match of text.matchAll(
            /^if \(!process\.env\.([A-Z][A-Z0-9_]+)\) throw new Error\(["'][^"'\r\n]*["']\);?[ \t]*$/gmu,
          )) {
            const name = match[1];
            if (
              !name ||
              names.includes(name) ||
              !names.some(
                (other) => other.toUpperCase().replaceAll("_", "") === name.replaceAll("_", ""),
              )
            )
              continue;
            findings.push({
              file: entry,
              service,
              applicationFile: posix.join(root, "package.json"),
              line: text.slice(0, match.index).split("\n").length,
              key: file + ":" + name,
              potential: true,
              detail:
                "The selected startup source guards an environment name that differs from a similar name in the service mapping.",
              evidence: [
                {
                  file,
                  detail:
                    "Compose selects the startup command and supplies the differently spelled key.",
                },
                {
                  file: dockerfile,
                  detail: "The single-stage image copies the local build context.",
                },
              ],
            });
          }
        }
      }
      return findings;
    },
  },
  {
    id: "DEP-007",
    category: "dependencies",
    title: "Workspace dependency target is absent from the declared workspace",
    description:
      "Compare name-based workspace protocol declarations with the root workspace package set.",
    technologies: ["Yarn", "pnpm"],
    severity: "warning",
    impact: "Workspace-aware installation may fail to resolve the local package.",
    recommendation: "Check the package name, workspace globs, and selected package manager.",
    applies: (ctx) => workspacePackages(ctx).packages.length > 0,
    evaluate: (ctx) => {
      const { file: configFile, packages } = workspacePackages(ctx);
      const graph = ctx.relationships;
      const configuration = graph.component(
        "workspace-config",
        configFile,
        "",
        ctx.owner(configFile),
      );
      if (!configuration) return;
      const names = new Map<string, Component[]>();
      for (const [file, raw] of packages) {
        const name = record(raw)["name"];
        if (typeof name !== "string" || name.length > 214) continue;
        const component = graph.component("package", file, "", ctx.owner(file));
        if (!component) return;
        const matches = names.get(name) ?? [];
        matches.push(component);
        names.set(name, matches);
      }
      return packages.flatMap(([file, raw]) =>
        ["dependencies", "devDependencies"].flatMap((section) =>
          Object.entries(record(record(raw)[section])).flatMap(([name, version]) => {
            if (typeof version !== "string" || !/^workspace:[*^~]$/u.test(version)) return [];
            const key = section + ":" + name;
            const source = graph.component("dependency", file, key, ctx.owner(file));
            if (!source) return [];
            const matches = names.get(name) ?? [];
            const state =
              matches.length === 1 ? "resolved" : matches.length ? "ambiguous" : "unresolved";
            const reason =
              matches.length === 1
                ? "observed"
                : matches.length
                  ? "multiple-candidates"
                  : "missing-target";
            const link = graph.relate(
              "workspace-target",
              source,
              matches.length === 1 ? matches[0] : configuration,
              state,
              reason,
              section,
              matches.length > 1 ? matches : [],
            );
            return link?.reason === "missing-target" && link.target
              ? [
                  {
                    file,
                    key,
                    potential: true,
                    detail:
                      "A name-based workspace dependency is absent from the inspected workspace package set.",
                    evidence: [
                      {
                        file: link.target.file,
                        detail:
                          "The workspace configuration declares the inspected package patterns.",
                      },
                    ],
                  },
                ]
              : [];
          }),
        ),
      );
    },
  },
  {
    id: "RUN-004",
    category: "runtime",
    title: "Multi-stage image runtime conflicts with the npm engine requirement",
    description:
      "Compare the selected final Docker stage's literal Node image with the adjacent package manifest.",
    technologies: ["Node.js", "Docker", "Docker Compose"],
    severity: "warning",
    impact: "The selected runtime stage may run the application on an unsupported Node version.",
    recommendation: "Align the selected runtime stage and npm engines.node requirement.",
    applies: (ctx) =>
      [...ctx.parsed.dockerfile.values()].some(
        ({ stages }) => stages.filter(({ baseImage }) => baseImage).length > 1,
      ),
    evaluate: (ctx) => {
      const observations: Observation[] = [];
      for (const [file, docker] of ctx.parsed.dockerfile) {
        const stages = docker.stages.filter(({ baseImage }) => baseImage);
        if (stages.length < 2 || docker.parseErrors.length) continue;
        const manifestFile = posix.join(posix.dirname(file), "package.json");
        const requirement = record(record(ctx.parsed.json.get(manifestFile))["engines"])["node"];
        const rawTargets = [...ctx.parsed.compose].flatMap(([composeFile, compose]) =>
          Object.entries(compose.services).flatMap(([service, raw]) => {
            const build = record(raw)["build"];
            if (build === undefined) return [];
            const settings = record(build);
            const root = literalPath(
              posix.dirname(composeFile),
              typeof build === "string" ? build : (settings["context"] ?? "."),
            );
            if (!root || literalPath(root, settings["dockerfile"] ?? "Dockerfile") !== file)
              return [];
            return [{ composeFile, service, target: settings["target"] }];
          }),
        );
        const targets = rawTargets.length
          ? rawTargets
          : [{ composeFile: undefined, service: undefined, target: undefined }];
        for (const { composeFile, service, target } of targets) {
          let stage =
            target === undefined ? stages.at(-1) : stages.find(({ name }) => name === target);
          if (!stage) continue;
          const visited = new Set<typeof stage>();
          while (stage && !visited.has(stage)) {
            visited.add(stage);
            const parent = stages.find((candidate) => candidate.name === stage?.baseImage);
            if (!parent) break;
            stage = parent;
          }
          const version =
            /^node:(\d+(?:\.\d+){0,2})(?:-(?:alpine|bookworm|bullseye|slim)[\w.-]*)?$/u.exec(
              stage.baseImage,
            )?.[1];
          if (!version || !incompatibleNode(requirement, version)) continue;
          observations.push({
            file,
            applicationFile: manifestFile,
            ...(service ? { service } : {}),
            potential: true,
            ...(composeFile ? { key: composeFile + ":" + service } : {}),
            detail:
              "The selected multi-stage Docker image uses a literal Node runtime outside the manifest engine range.",
            evidence: [
              {
                file: manifestFile,
                detail: "The adjacent manifest defines the Node.js engine requirement.",
              },
              ...(composeFile
                ? [
                    {
                      file: composeFile,
                      detail: "The Compose service selects this Docker build and runtime stage.",
                    },
                  ]
                : []),
            ],
          });
        }
      }
      return observations;
    },
  },
  {
    id: "RUN-005",
    category: "runtime",
    title: "Python Docker runtime conflicts with the declared Python requirement",
    description:
      "Compare the final literal Python image with supported stable release constraints in pyproject.toml.",
    technologies: ["Python", "Docker"],
    severity: "warning",
    impact: "The image may run a Python version below the application's declared requirement.",
    recommendation:
      "Align the runtime image version with the application's requires-python declaration.",
    applies: (ctx) =>
      [...ctx.parsed.toml.keys()].some((file) => posix.basename(file) === "pyproject.toml"),
    evaluate: (ctx) =>
      [...ctx.parsed.dockerfile].flatMap(([file, docker]) => {
        if (docker.parseErrors.length) return [];
        const manifest = posix.join(posix.dirname(file), "pyproject.toml");
        const requirement = record(record(ctx.parsed.toml.get(manifest))["project"])[
          "requires-python"
        ];
        const stage = docker.stages.at(-1);
        const pin =
          /^python:(\d+\.\d+(?:\.\d+)?)(?:-(?:alpine|bookworm|bullseye|slim)[\w.-]*)?$/u.exec(
            stage?.baseImage ?? "",
          );
        if (!incompatiblePython(requirement, pin?.[1])) return [];
        return [
          {
            file,
            applicationFile: manifest,
            potential: true,
            detail:
              "The final Docker image's Python release is outside the declared supported range.",
            evidence: [
              {
                file: manifest,
                detail:
                  "The adjacent Python manifest declares the applicable Python release range.",
              },
            ],
          },
        ];
      }),
  },
  {
    id: "BUILD-002",
    category: "build",
    title: "TypeScript build output and startup path use different directories",
    description:
      "Compare plain tsc builds and literal Node startup paths against an explicit TypeScript outDir.",
    technologies: ["Node.js", "TypeScript"],
    severity: "warning",
    impact: "Startup may reference an artifact outside the declared compiler output.",
    recommendation:
      "Review the actual compiler outputs and align the startup path with the intended artifact.",
    applies: (ctx) =>
      [...ctx.parsed.json.keys()].some((file) => posix.basename(file) === "tsconfig.json"),
    evaluate: (ctx) =>
      manifests(ctx).flatMap(([file, raw]) => {
        const scripts = record(record(raw)["scripts"]);
        if (
          scripts["build"] !== "tsc" ||
          Object.hasOwn(scripts, "prestart") ||
          Object.hasOwn(scripts, "postbuild") ||
          typeof scripts["start"] !== "string"
        )
          return [];
        const start = /^node (\.\/[\w./-]+\.js)$/u.exec(scripts["start"])?.[1];
        const base = posix.dirname(file);
        const configFile = posix.join(base, "tsconfig.json");
        const config = record(ctx.parsed.json.get(configFile));
        if (config["extends"] || config["references"]) return [];
        const compiler = record(config["compilerOptions"]);
        const output = literalPath(base, compiler["outDir"]);
        const startup = literalPath(base, start);
        if (
          !output ||
          !startup ||
          output === "." ||
          compiler["noEmit"] ||
          compiler["outFile"] ||
          compiler["emitDeclarationOnly"] ||
          startup.startsWith(output + "/") ||
          ctx.entries.has(startup)
        )
          return [];
        return [
          {
            file,
            potential: true,
            detail: "The literal startup path is outside the explicit TypeScript output directory.",
            expected: "The startup file is produced at the path used by the deployment command.",
            evidence: [
              {
                file: configFile,
                detail: "The TypeScript configuration defines a different output directory.",
              },
            ],
          },
        ];
      }),
  },
];
