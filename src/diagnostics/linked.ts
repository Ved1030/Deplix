import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { localDependency } from "./source-packages.js";
import type { DiagnosticRule, Observation } from "./rules.js";

function services(context: DiagnosticContext) {
  return [...context.parsed.compose].flatMap(([file, compose]) =>
    Object.entries(compose.services).map(([service, raw]) => ({
      file,
      service,
      compose,
      config: record(raw),
    })),
  );
}

function proxyConfigs(config: Record<string, unknown>): string[] {
  const image = config["image"];
  const mounts = config["volumes"];
  if (typeof image !== "string" || !Array.isArray(mounts)) return [];
  const nginx = /^(?:docker\.io\/library\/)?nginx(?=[:@]|$)/u.test(image);
  const caddy = /^(?:docker\.io\/library\/)?caddy(?=[:@]|$)/u.test(image);
  if (
    (!nginx && !caddy) ||
    ["entrypoint", "command", "extends", "network_mode"].some((key) => Object.hasOwn(config, key))
  )
    return [];
  return mounts.flatMap((mount: unknown) => {
    const bind = record(mount);
    const [source, target] =
      typeof mount === "string"
        ? mount.split(":")
        : bind["type"] === "bind"
          ? [bind["source"], bind["target"]]
          : [];
    return typeof source === "string" &&
      /^\.\.?\//u.test(source) &&
      typeof target === "string" &&
      ((nginx && /^\/etc\/nginx\/conf\.d\/[\w.-]+\.conf$/u.test(target)) ||
        (caddy && target === "/etc/caddy/Caddyfile"))
      ? [source]
      : [];
  });
}

function networks(config: Record<string, unknown>): string[] {
  const value = config["networks"];
  if (value === undefined) return ["default"];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : Object.keys(record(value));
}

export const linkedRules: readonly DiagnosticRule[] = [
  {
    id: "DEPLOY-002",
    category: "deployment",
    title: "Declared deployment base directory is missing locally",
    description:
      "Check literal Render service rootDir and Netlify build.base fields against the workspace.",
    technologies: ["Render", "Netlify"],
    severity: "warning",
    impact: "A deployment build may run from an unavailable working directory.",
    recommendation:
      "Check the service or site root against the intended deployment checkout and adjust the explicit directory if needed.",
    verification:
      "Resolve the configured base or root from the deployment checkout and verify the expected application is there.",
    applies: (ctx) =>
      [...ctx.parsed.toml.keys()].some((file) => posix.basename(file) === "netlify.toml") ||
      [...ctx.parsed.yaml.keys()].some((file) => /^render\.ya?ml$/u.test(posix.basename(file))),
    evaluate: async (ctx) => {
      const sites = [...ctx.parsed.toml]
        .filter(([file]) => posix.basename(file) === "netlify.toml")
        .map(([file, raw]) => ({ file, paths: [record(record(raw)["build"])["base"]] }));
      const services = [...ctx.parsed.yaml]
        .filter(([file]) => /^render\.ya?ml$/u.test(posix.basename(file)))
        .map(([file, raw]) => {
          const units = record(raw)["services"];
          return {
            file,
            paths: Array.isArray(units) ? units.map((unit) => record(unit)["rootDir"]) : [],
          };
        });
      const observations: Observation[] = [];
      for (const { file, paths } of [...sites, ...services]) {
        for (const [index, base] of paths.entries()) {
          const path = literalPath(posix.dirname(file), base);
          if (path && (await ctx.missing(path)))
            observations.push({
              file,
              key: String(index),
              potential: true,
              detail:
                "An explicitly configured deployment base directory is missing from the local workspace.",
              expected: "The deployment checkout contains the configured base directory.",
            });
        }
      }
      return observations;
    },
  },
  {
    id: "PROXY-002",
    category: "proxy",
    title: "Container proxy targets a Compose service's published host port",
    description:
      "Compare a mounted Nginx or Caddy configuration with a named service on a shared Compose network.",
    technologies: ["Docker Compose", "Nginx", "Caddy"],
    severity: "warning",
    impact: "The proxy may connect to the wrong port on the upstream container.",
    recommendation:
      "Verify the upstream listener and use the container port in the proxy target. Check the effective Compose deployment before changing it.",
    verification:
      "Compare the proxy target with the upstream listener and the container side of the effective Compose port mapping.",
    applies: (ctx) => services(ctx).some(({ config }) => proxyConfigs(config).length > 0),
    unavailableReason:
      "A mounted proxy configuration was not inspected within the workspace or supplemental read limits.",
    unavailableCode: "read-limit",
    evaluate: async (ctx) => {
      const findings: Observation[] = [];
      for (const { file, compose, service, config } of services(ctx)) {
        for (const mount of proxyConfigs(config)) {
          const proxy = literalPath(posix.dirname(file), mount);
          if (!proxy) continue;
          const text = await ctx.text(proxy);
          if (text === undefined) return;
          for (const [index, line] of text.split("\n").entries()) {
            const target =
              /^[ \t]*(?:proxy_pass[ \t]+https?:\/\/|reverse_proxy[ \t]+(?:https?:\/\/)?)([\w-]+):(\d+)(?:[;/ \t\r]|$)/u.exec(
                line,
              );
            const name = target?.[1];
            if (!name || name === service || !Object.hasOwn(compose.services, name)) continue;
            const upstream = record(compose.services[name]);
            if (
              ["network_mode", "extends"].some((key) => Object.hasOwn(upstream, key)) ||
              !networks(config).some((network) => networks(upstream).includes(network))
            )
              continue;
            const ports = upstream["ports"];
            const mapping =
              Array.isArray(ports) && ports.length === 1 && typeof ports[0] === "string"
                ? /^(\d+):(\d+)(?:\/tcp)?$/u.exec(ports[0])
                : null;
            if (!mapping || mapping[1] !== target?.[2] || mapping[1] === mapping[2]) continue;
            const graph = ctx.relationships;
            const owner = ctx.owner(file);
            const source = graph.component(
              "source",
              proxy,
              JSON.stringify([file, service, index]),
              owner,
            );
            const destination = graph.component("compose-service", file, name, owner);
            if (!source || !destination) continue;
            const link = graph.relate(
              "proxy-upstream",
              source,
              destination,
              "inferred",
              "incompatible",
              "upstream",
            );
            if (!link?.target) continue;
            findings.push({
              file: proxy,
              line: index + 1,
              service: name,
              key: file + ":" + service,
              potential: true,
              detail:
                "A container-local proxy target uses the upstream service's published host port.",
              expected:
                "A proxy on the shared Compose network uses the upstream container listener port.",
              evidence: [
                {
                  file: link.target.file,
                  detail:
                    "The inspected Compose file mounts this proxy configuration, connects both services, and declares a different internal port.",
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
    id: "ENV-002",
    category: "environment",
    title: "Required Compose environment file is missing",
    description: "Check a literal required env_file path against the selected workspace.",
    technologies: ["Docker Compose"],
    severity: "error",
    impact: "Compose can fail to load the service configuration.",
    recommendation:
      "Correct the env_file reference or provision the required file through the intended secret-management process.",
    verification:
      "Confirm the effective Compose environment-file path exists and is available to the deployment process.",
    applies: (ctx) => services(ctx).some(({ config }) => Object.hasOwn(config, "env_file")),
    evaluate: async (ctx) => {
      const observations: Observation[] = [];
      for (const { file, service, config } of services(ctx)) {
        const value = config["env_file"];
        const declarations = Array.isArray(value) ? value : [value];
        for (const [index, declaration] of declarations.entries()) {
          const entry = record(declaration);
          if (entry["required"] === false || typeof entry["required"] === "string") continue;
          const path = literalPath(
            posix.dirname(file),
            typeof declaration === "string" ? declaration : entry["path"],
          );
          if (path && (await ctx.missing(path)))
            observations.push({
              file,
              service,
              key: String(index),
              detail:
                "An explicitly required local environment file is missing from the workspace.",
              expected: "The required local Compose environment-file path resolves to a file.",
            });
        }
      }
      return observations;
    },
  },
  {
    id: "DOCK-004",
    category: "docker",
    title: "Compose points to a missing local Dockerfile",
    description: "Resolve an explicit Dockerfile path relative to the known local build context.",
    technologies: ["Docker Compose"],
    severity: "error",
    impact: "The declared service build cannot use the specified local Dockerfile.",
    recommendation:
      "Restore the Dockerfile or correct the path relative to the declared build context.",
    verification:
      "Check the selected Compose file and resolve the Dockerfile path from its build context.",
    applies: (ctx) =>
      services(ctx).some(({ config }) => typeof record(config["build"])["dockerfile"] === "string"),
    evaluate: async (ctx) => {
      const observations: Observation[] = [];
      for (const { file, service, config } of services(ctx)) {
        const build = record(config["build"]);
        if (Object.hasOwn(build, "dockerfile_inline") || Object.hasOwn(config, "extends")) continue;
        const root = literalPath(posix.dirname(file), build["context"] ?? ".");
        if (!root || (root !== "." && !ctx.entries.get(root)?.isDirectory)) continue;
        const target = literalPath(root, build["dockerfile"]);
        if (target && (await ctx.missing(target)))
          observations.push({
            file,
            service,
            detail:
              "The literal Dockerfile path does not exist relative to its declared local build context.",
            expected: "The explicit Dockerfile reference resolves inside the workspace.",
          });
      }
      return observations;
    },
  },
  {
    id: "APP-002",
    category: "configuration",
    title: "Literal npm startup script references a missing local source entry",
    description:
      "Check a simple node invocation where the manifest declares no relevant npm build lifecycle.",
    technologies: ["Node.js", "npm"],
    severity: "warning",
    impact: "The start command may fail before loading the application.",
    recommendation:
      "Restore the entry source, update the start command, or verify how the deployment generates this file.",
    verification:
      "Resolve the node entry path from the npm manifest and verify it exists before startup.",
    applies: (ctx) =>
      [...ctx.parsed.json.keys()].some((file) => posix.basename(file) === "package.json"),
    evaluate: async (ctx) => {
      const observations: Observation[] = [];
      for (const [file, raw] of ctx.parsed.json) {
        if (posix.basename(file) !== "package.json") continue;
        const scripts = record(record(raw)["scripts"]);
        const start = scripts["start"];
        if (
          typeof start !== "string" ||
          Object.keys(scripts).some((script) =>
            /^(?:prestart|prepare|prepublish|postinstall|build(?::|$)|generate(?::|$))/u.test(
              script,
            ),
          )
        )
          continue;
        const entry = /^node[ \t]+(\.\/[\w./-]+\.(?:js|cjs|mjs))[ \t]*$/u.exec(start)?.[1];
        if (
          !entry ||
          entry.split("/").some((part) => /^(?:dist|build|out|coverage|generated)$/iu.test(part))
        )
          continue;
        const target = literalPath(posix.dirname(file), entry);
        if (target && (await ctx.missing(target)))
          observations.push({
            file,
            potential: true,
            detail:
              "The literal npm start command points to a missing local JavaScript source entry.",
            expected: "The node entry path is present when npm start runs.",
          });
      }
      return observations;
    },
  },
  {
    id: "DEP-004",
    category: "dependencies",
    title: "Literal local npm dependency points to a missing path",
    description: "Check in-workspace file: paths in npm dependency declarations.",
    technologies: ["npm"],
    severity: "error",
    impact: "Installation may fail to resolve a dependency from the declared local path.",
    recommendation:
      "Restore the local package or archive, or update the file: reference and its lockfile.",
    verification:
      "Check the file: path relative to the manifest and confirm its intended package or archive exists.",
    applies: (ctx) =>
      [...ctx.parsed.json.keys()].some((file) => posix.basename(file) === "package.json"),
    evaluate: async (ctx) => {
      const observations: Observation[] = [];
      for (const [file, raw] of ctx.parsed.json) {
        if (posix.basename(file) !== "package.json") continue;
        const manifest = record(raw);
        for (const section of ["dependencies", "devDependencies"]) {
          for (const [name, specification] of Object.entries(record(manifest[section]))) {
            if (typeof specification !== "string") continue;
            const target = localDependency(file, specification);
            if (target && (await ctx.missing(target)))
              observations.push({
                file,
                key: section + ":" + name,
                detail:
                  "A literal file:, link: or portal: dependency points to a missing in-workspace path.",
                expected:
                  "The local dependency path resolves to its intended package directory or archive.",
              });
          }
        }
      }
      return observations;
    },
  },
];
