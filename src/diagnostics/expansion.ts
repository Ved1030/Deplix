import { posix } from "node:path";
import { isolationRisks } from "./infrastructure-security.js";
import { serviceActivation } from "./compose-selection.js";
import { semver } from "../utils/semver.js";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const dockerfiles = (context: DiagnosticContext) =>
  [...context.entries.values()].filter(
    (entry) => !entry.isDirectory && posix.basename(entry.relativePath) === "Dockerfile",
  );
const workflows = (context: DiagnosticContext) =>
  [...context.parsed.yaml].filter(([file]) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file));

/** Report a contradiction only when no version represented by the literal pin can satisfy the requirement. */
export function incompatibleNode(requirement: unknown, version: unknown): boolean {
  if (
    typeof requirement !== "string" ||
    requirement.length > 256 ||
    (typeof version !== "string" && typeof version !== "number")
  )
    return false;
  const pin = String(version);
  if (pin.length > 128) return false;
  const required = semver.validRange(requirement);
  if (!required) return false;
  const exact = semver.valid(pin);
  if (exact) return !semver.satisfies(exact, required);
  if (!/^v?\d{1,8}(?:\.(?:\d{1,8}|[xX*]))?(?:\.[xX*])?$/u.test(pin)) return false;
  const range = semver.validRange(pin);
  return range !== null && !semver.intersects(range, required);
}

function runtimeObservation(
  ctx: DiagnosticContext,
  file: string,
  manifestFile: string,
  version: unknown,
  key?: string,
): Observation[] {
  const manifest = record(ctx.parsed.json.get(manifestFile));
  const requirement = record(manifest["engines"])["node"];
  if (typeof requirement !== "string" || version === undefined) return [];
  const owner = ctx.owner(manifestFile);
  const graph = ctx.relationships;
  const source = graph.component("runtime-selection", file, key ?? "", owner);
  const target = graph.component("runtime-requirement", manifestFile, "node", owner);
  if (!source || !target) return [];
  const incompatible = incompatibleNode(requirement, version);
  const relation = graph.relate(
    "selects-runtime",
    source,
    target,
    incompatible ? "contradictory" : "resolved",
    incompatible ? "incompatible" : "observed",
    "node",
  );
  if (relation?.state !== "contradictory" || !relation.target) return [];
  return [
    {
      file,
      ...(key ? { key } : {}),
      applicationFile: relation.target.file,
      correlation: {
        key: JSON.stringify(["node-engine", manifestFile]),
        reason: "The affected runtime declarations conflict with the same npm engine requirement.",
      },
      detail: "The literal Node.js version falls outside the supported manifest engine range.",
      evidence: [
        {
          file: relation.target.file,
          detail: "The associated npm manifest declares the Node.js engine requirement.",
        },
      ],
    },
  ];
}

export const expandedRules: readonly DiagnosticRule[] = [
  {
    id: "DB-002",
    category: "database",
    title: "An internal database URL uses the Compose published host port",
    description:
      "Compare literal database URLs in a service env_file with the target database service mapping.",
    technologies: ["Docker Compose", "PostgreSQL", "MySQL", "MongoDB", "Redis"],
    severity: "warning",
    impact: "The application may be unable to connect to its database on the Compose network.",
    recommendation:
      "Use the database service's internal port in the container connection URL. Check the effective Compose configuration before changing the value.",
    applies: (ctx) =>
      [...ctx.compose.values()].some((compose) =>
        Object.values(compose.services).some(
          (service) => typeof record(service)["env_file"] === "string",
        ),
      ),
    unavailableReason:
      "A literal service env_file could not be read within the workspace and resource limits.",
    evaluate: async (ctx) => {
      const findings: Observation[] = [];
      for (const [file, compose] of ctx.compose) {
        for (const [service, raw] of Object.entries(compose.services)) {
          const config = record(raw);
          if (["network_mode", "networks", "extends"].some((key) => Object.hasOwn(config, key)))
            continue;
          const envFile = literalPath(posix.dirname(file), config["env_file"]);
          if (!envFile) continue;
          const text = await ctx.text(envFile);
          if (text === undefined) return;
          if (Object.keys(record(config["environment"])).length > 0) continue;
          const urls = [
            ...text.matchAll(
              /^[ \t]*(?:DATABASE_URL|REDIS_URL)[ \t]*=[ \t]*(?:postgres(?:ql)?|mysql|mongodb|redis):\/\/(?:[^\s@/$]+@)?([\w-]+):(\d+)(?:\/[\w.-]*)?[ \t]*$/gmu,
            ),
          ];
          for (const [index, url] of urls.entries()) {
            const name = url[1] ?? "";
            if (!Object.hasOwn(compose.services, name)) continue;
            const db = record(compose.services[name]);
            if (["network_mode", "networks", "extends"].some((key) => Object.hasOwn(db, key)))
              continue;
            if (
              !/^(?:postgres|mysql|mariadb|mongo|redis|valkey)(?:[:@]|$)/u.test(String(db["image"]))
            )
              continue;
            const ports = db["ports"];
            if (!Array.isArray(ports) || ports.length !== 1) continue;
            const mapping = /^(\d+):(\d+)(?:\/tcp)?$/u.exec(String(ports[0]));
            if (
              !mapping ||
              Number(mapping[1]) !== Number(url[2]) ||
              Number(mapping[1]) === Number(mapping[2])
            )
              continue;
            findings.push({
              file: envFile,
              service,
              key: name + ":" + index,
              potential: true,
              detail:
                "A literal database URL addresses the named Compose service using its published host port.",
              evidence: [
                {
                  file,
                  detail:
                    "The service loads this environment file and the database declares a different internal target port.",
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
    id: "SEC-003",
    category: "security",
    title: "Compose grants privileged mode or mounts the Docker socket",
    description: "Identify explicit privileged mode and recognized Docker socket bind mounts.",
    technologies: ["Docker Compose"],
    severity: "warning",
    impact: "The container can gain broad host privileges or control the Docker daemon.",
    recommendation:
      "Review the service's privileges and replace socket access or privileged mode with narrower permissions.",
    verification:
      "Check the effective service isolation settings and the workload's documented permissions.",
    applies: (ctx) => ctx.compose.size > 0,
    evaluate: (ctx) => {
      let uncertain = false;
      const findings = [...ctx.compose].flatMap(([file, compose]) =>
        Object.entries(compose.services).flatMap(([service, raw]) => {
          const config = record(raw);
          ctx.scan.cancellationToken.throwIfCancelled();
          const activation = serviceActivation(config, ctx.composeSelection?.profiles);
          if (activation === "inactive") return [];
          const observations: Observation[] = [];
          const mounts: unknown = config["volumes"];
          const managesDocker =
            typeof config["image"] === "string" &&
            /^(?:(?:docker\.io\/)?library\/)?docker:[\w.-]*dind(?:-[\w.-]+)?$/u.test(
              config["image"],
            );
          if (config["privileged"] === true)
            observations.push({
              file,
              service,
              key: "privileged",
              potential: true,
              detail: managesDocker
                ? "The selected Docker-in-Docker service requests privileged mode. Its intended management role still grants broad host privileges."
                : "The inspected service explicitly requests privileged mode.",
            });
          if (
            Array.isArray(mounts) &&
            mounts.some((mount: unknown) => {
              const bind = record(mount);
              const source =
                typeof mount === "string"
                  ? mount.split(":")[0]
                  : bind["type"] === "bind"
                    ? bind["source"]
                    : undefined;
              return source === "/var/run/docker.sock" || source === "/run/docker.sock";
            })
          )
            observations.push({
              file,
              service,
              key: "socket",
              potential: true,
              detail:
                "The inspected service explicitly bind-mounts a recognized Docker socket path.",
            });
          observations.push(
            ...isolationRisks(config).map(({ key, detail }) => ({
              file,
              service,
              key,
              detail,
              potential: true,
            })),
          );
          if (activation === "unknown") {
            uncertain ||= observations.length > 0;
            return [];
          }
          return observations;
        }),
      );
      return uncertain
        ? {
            observations: findings,
            incomplete: true,
            reasonCode: "unsupported-syntax",
            reason: "An isolation risk depends on unresolved profile activation.",
          }
        : findings;
    },
  },
  {
    id: "DEP-003",
    category: "dependencies",
    title: "Dependency declarations differ from the adjacent npm lockfile",
    description:
      "Compare the root dependency specifications recorded in npm lockfile versions 2 and 3.",
    technologies: ["npm"],
    severity: "warning",
    impact: "A clean install may use stale dependency metadata or fail.",
    recommendation:
      "Review the manifest and regenerate the lockfile with the intended npm version when the manifest changes.",
    applies: (ctx) =>
      [...ctx.parsed.json.keys()].some((file) => posix.basename(file) === "package-lock.json"),
    evaluate: (ctx) =>
      [...ctx.parsed.json].flatMap(([file, rawLock]) => {
        if (posix.basename(file) !== "package-lock.json") return [];
        const lock = record(rawLock);
        if (lock["lockfileVersion"] !== 2 && lock["lockfileVersion"] !== 3) return [];
        const manifestFile = posix.join(posix.dirname(file), "package.json");
        const manifest = ctx.parsed.json.get(manifestFile);
        const root = record(lock["packages"])[""];
        if (!manifest || !root) return [];
        const sections = [
          "dependencies",
          "devDependencies",
          "optionalDependencies",
          "peerDependencies",
        ];
        const differs = sections.some((section) => {
          const declared = record(record(manifest)[section]);
          const recorded = record(record(root)[section]);
          const entries = [...Object.entries(declared), ...Object.entries(recorded)];
          return (
            entries.every(([, value]) => typeof value === "string") &&
            entries.some(([name]) => declared[name] !== recorded[name])
          );
        });
        return differs
          ? [
              {
                file,
                applicationFile: manifestFile,
                potential: true,
                detail:
                  "At least one dependency specification differs between the manifest and the npm lockfile root entry.",
                evidence: [
                  {
                    file: manifestFile,
                    detail: "The adjacent manifest supplies the current dependency specifications.",
                  },
                ],
              },
            ]
          : [];
      }),
  },
  {
    id: "RUN-002",
    category: "runtime",
    title: "Docker Node.js runtime conflicts with the npm engine requirement",
    description: "Compare a single-stage Node.js Dockerfile against an adjacent npm manifest.",
    technologies: ["Node.js", "Docker"],
    severity: "error",
    impact: "The image can build or run with an unsupported Node.js runtime.",
    recommendation:
      "Align the base image and engines.node. Verify the resolved image version in the deployment build.",
    applies: (ctx) =>
      dockerfiles(ctx).some(({ relativePath }) =>
        ctx.parsed.json.has(posix.join(posix.dirname(relativePath), "package.json")),
      ),
    unavailableReason:
      "An adjacent Dockerfile exceeded the diagnostic read budget or was inaccessible.",
    evaluate: async (ctx) => {
      const findings: Observation[] = [];
      for (const { relativePath: file } of dockerfiles(ctx)) {
        const manifestFile = posix.join(posix.dirname(file), "package.json");
        if (!ctx.parsed.json.has(manifestFile)) continue;
        const text = await ctx.text(file);
        if (text === undefined) return;
        const stages = text.match(/^[ \t]*FROM\b[^\r\n]*/gimu);
        if (stages?.length !== 1) continue;
        const version =
          /^[ \t]*FROM[ \t]+(?:docker\.io\/library\/)?node:(\d+(?:\.\d+){0,2})(?:-(?:alpine|bookworm|bullseye|buster|slim|trixie)[\w.-]*)?(?:\s|$)/iu.exec(
            stages[0] ?? "",
          )?.[1];
        findings.push(...runtimeObservation(ctx, file, manifestFile, version));
      }
      return findings;
    },
  },
  {
    id: "RUN-003",
    category: "runtime",
    title: "GitHub Actions Node.js runtime conflicts with the npm engine requirement",
    description:
      "Compare setup-node against the root manifest when the job also runs a literal root npm command.",
    technologies: ["Node.js", "GitHub Actions"],
    severity: "warning",
    impact: "A CI job can test a runtime outside the application's declared range.",
    recommendation: "Review the workflow and align supported matrix versions with engines.node.",
    applies: (ctx) => ctx.parsed.json.has("package.json") && workflows(ctx).length > 0,
    evaluate: (ctx) =>
      workflows(ctx).flatMap(([file, workflow]) =>
        Object.entries(record(record(workflow)["jobs"])).flatMap(([name, rawJob]) => {
          const job = record(rawJob);
          const steps = job["steps"];
          if (
            !Array.isArray(steps) ||
            Object.hasOwn(job, "if") ||
            job["container"] ||
            job["defaults"] ||
            record(workflow)["defaults"]
          )
            return [];
          const entries = steps.map(record);
          if (
            !entries.some(
              (step) =>
                !Object.hasOwn(step, "if") &&
                !step["working-directory"] &&
                /^npm (?:ci|test|run [\w:-]+)$/u.test(String(step["run"])),
            )
          )
            return [];
          const strategy = record(job["strategy"]);
          const matrix = record(strategy["matrix"]);
          if (matrix["include"] || matrix["exclude"]) return [];
          return entries.flatMap((step, index) => {
            if (
              Object.hasOwn(step, "if") ||
              !/^actions\/setup-node@[^\s]+$/u.test(String(step["uses"]))
            )
              return [];
            const version = record(step["with"])["node-version"];
            const axis = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/u.exec(String(version))?.[1];
            const values = axis ? matrix[axis] : [version];
            return Array.isArray(values)
              ? values.flatMap((value, valueIndex) =>
                  runtimeObservation(
                    ctx,
                    file,
                    "package.json",
                    value,
                    `${name}:${index}:${valueIndex}`,
                  ),
                )
              : [];
          });
        }),
      ),
  },
  {
    id: "DOCK-003",
    category: "docker",
    title: "Docker startup references a missing npm script",
    description:
      "Check an exec-form npm CMD against the npm manifest copied into the same working directory.",
    technologies: ["Node.js", "Docker"],
    severity: "warning",
    impact: "The default image command may fail at application startup.",
    recommendation:
      "Define the intended script or update the image command and related deployment commands.",
    applies: (ctx) => dockerfiles(ctx).length > 0,
    unavailableReason: "A Dockerfile exceeded the diagnostic read budget or was inaccessible.",
    evaluate: async (ctx) => {
      const findings: Observation[] = [];
      for (const { relativePath: file } of dockerfiles(ctx)) {
        const manifestFile = posix.join(posix.dirname(file), "package.json");
        const manifest = ctx.parsed.json.get(manifestFile);
        if (!manifest) continue;
        const text = await ctx.text(file);
        if (text === undefined) return;
        if (/#\s*escape\s*=|\\\r?\n|^[ \t]*(?:ENTRYPOINT|ONBUILD)\b/imu.test(text)) continue;
        if (text.match(/^[ \t]*FROM\b/gimu)?.length !== 1) continue;
        const workdir = /^[ \t]*WORKDIR[ \t]+\/[\w/-]+[ \t]*$/imu.exec(text);
        const copy =
          /^[ \t]*COPY[ \t]+(?:package\.json(?:[ \t]+package-lock\.json)?|package-lock\.json[ \t]+package\.json)[ \t]+\.\/[ \t]*$/imu.exec(
            text,
          );
        if (
          text.match(/^[ \t]*WORKDIR\b/gimu)?.length !== 1 ||
          !workdir ||
          !copy ||
          copy.index < workdir.index
        )
          continue;
        const commands = [...text.matchAll(/^[ \t]*CMD[ \t]+([^\r\n]+)/gimu)];
        const script = /^\[\s*"npm"\s*,\s*"run"\s*,\s*"([\w:-]+)"\s*\]\s*$/u.exec(
          commands.at(-1)?.[1] ?? "",
        )?.[1];
        if (!script || Object.hasOwn(record(record(manifest)["scripts"]), script)) continue;
        findings.push({
          file,
          applicationFile: manifestFile,
          key: script,
          potential: true,
          detail:
            "The literal image command references a script absent from the adjacent manifest.",
          evidence: [
            { file: manifestFile, detail: "The matching manifest does not declare this script." },
          ],
          correlation: {
            key: JSON.stringify([manifestFile, script]),
            reason: "Commands name the same missing script in the same package manifest.",
          },
        });
      }
      return findings;
    },
  },
];
