import { isIP } from "node:net";
import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { serviceActivation } from "./compose-selection.js";
import { database } from "./database-readiness.js";
import { environmentMapping } from "./environment.js";
import { networks } from "./linked.js";
import type { DiagnosticRule, Observation } from "./rules.js";

export function securityServices(ctx: DiagnosticContext) {
  return [...ctx.compose].flatMap(([file, compose]) =>
    ctx.includes(file)
      ? Object.entries(compose.services).flatMap(([service, raw]) => {
          const config = record(raw);
          const activation = serviceActivation(config, ctx.composeSelection?.profiles);
          return activation === "inactive" ? [] : [{ file, service, config, activation, compose }];
        })
      : [],
  );
}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export function isolationRisks(config: Record<string, unknown>) {
  const risks: { key: string; detail: string }[] = [];
  for (const mount of Array.isArray(config["volumes"]) ? config["volumes"] : []) {
    const long = record(mount);
    const [source, destination, flags] =
      typeof mount === "string"
        ? mount.split(":")
        : [long["type"] === "bind" ? long["source"] : undefined, long["target"], undefined];
    if (typeof source !== "string" || typeof destination !== "string") continue;
    if (
      source === "/" &&
      long["read_only"] !== true &&
      !String(flags ?? "")
        .split(",")
        .includes("ro")
    )
      risks.push({
        key: "host-root",
        detail: "A writable host root bind exposes host filesystem contents to container writes.",
      });
    else if (
      source === "/etc" ||
      /^\/(?:etc\/(?:shadow|sudoers|ssh|ssl\/private)|proc|sys|root|var\/lib\/docker)(?:\/|$)/u.test(
        source,
      ) ||
      /^\/home\/[^/]+\/\.ssh(?:\/|$)/u.test(source)
    )
      risks.push({
        key: "host-sensitive",
        detail: "A bind mount exposes a sensitive host directory or file to the container.",
      });
  }
  if (
    strings(config["cap_add"]).some((cap) =>
      /^(?:CAP_)?(?:SYS_ADMIN|SYS_MODULE|SYS_PTRACE|DAC_READ_SEARCH|ALL)$/iu.test(cap),
    )
  )
    risks.push({
      key: "capabilities",
      detail:
        "The service adds a capability with broad host or process access. Review the minimum required capabilities.",
    });
  for (const option of ["seccomp", "apparmor"])
    if (
      strings(config["security_opt"]).some(
        (value) => value === option + "=unconfined" || value === option + ":unconfined",
      )
    )
      risks.push({
        key: option,
        detail:
          option === "seccomp"
            ? "The service explicitly disables seccomp confinement."
            : "The service explicitly disables AppArmor confinement.",
      });
  for (const namespace of ["pid", "ipc"])
    if (config[namespace] === "host")
      risks.push({
        key: "host-" + namespace,
        detail:
          namespace === "pid"
            ? "The service shares the host process namespace."
            : "The service shares the host IPC namespace.",
      });
  if (
    strings(config["devices"]).some((mapping) =>
      /^\/dev\/(?:mem|kmem|kmsg|sd[a-z]\d*|nvme\d+n\d+(?:p\d+)?)(?=:|$)/u.test(mapping),
    ) ||
    strings(config["device_cgroup_rules"]).some((rule) => /^a\s+\*:\*\s+rwm$/u.test(rule))
  )
    risks.push({
      key: "device",
      detail: "An explicit device grant permits access to sensitive host devices.",
    });
  if (
    config["privileged"] === true &&
    strings(config["security_opt"]).includes("no-new-privileges:true")
  )
    risks.push({
      key: "isolation-conflict",
      detail:
        "The service combines privileged mode with a restrictive isolation setting. Review the effective protection independently.",
    });
  return risks;
}

function dockerfileFor(file: string, config: Record<string, unknown>) {
  const build = config["build"];
  const settings = record(build);
  if (!build || settings["dockerfile_inline"] !== undefined) return;
  const root = literalPath(
    posix.dirname(file),
    typeof build === "string" ? build : (settings["context"] ?? "."),
  );
  return root && literalPath(root, settings["dockerfile"] ?? "Dockerfile");
}

function imageUser(ctx: DiagnosticContext, file: string, target: unknown) {
  const docker = ctx.parsed.dockerfile.get(file);
  if (!docker || docker.parseErrors.length) return;
  const stages = new Map<string, { owner?: string; userFileLine?: number }>();
  let effective: { owner?: string; userFileLine?: number } = {};
  for (const stage of docker.stages) {
    const inherited = stages.get(stage.baseImage.toLowerCase());
    effective = { ...inherited };
    for (const item of stage.instructions)
      if (item.instruction === "USER")
        effective = { owner: item.value.trim(), userFileLine: item.line };
    if (target !== undefined && stage.name === target) return effective;
    if (stage.name) stages.set(stage.name.toLowerCase(), effective);
  }
  return target === undefined ? effective : undefined;
}

function rootUser(user: unknown) {
  return (
    user === 0 || (typeof user === "string" && /^(?:root|0+)(?::[\w.-]+)?$/u.test(user.trim()))
  );
}

function incomplete(observations: Observation[], uncertain: boolean) {
  return uncertain
    ? {
        observations,
        incomplete: true as const,
        reasonCode: "unsupported-syntax" as const,
        reason: "Some effective infrastructure settings require unresolved configuration.",
      }
    : observations;
}

export const executionSecurity: DiagnosticRule = {
  id: "SEC-004",
  category: "security",
  title: "Explicit container root execution",
  description: "Assess explicit Dockerfile and Compose user selection.",
  technologies: ["Dockerfile", "Docker Compose"],
  severity: "warning",
  impact: "Root execution increases the impact of unintended permissions within the container.",
  recommendation: "Use a verified non-root runtime identity when supported by the workload.",
  verification: "Inspect the selected image stage and effective user override.",
  applies: (ctx) => ctx.parsed.dockerfile.size > 0 || ctx.compose.size > 0,
  evaluate(ctx) {
    const observations: Observation[] = [];
    const associated = new Set<string>();
    let uncertain = false;
    for (const [file, compose] of ctx.parsed.compose) {
      if (
        !ctx.includes(file) ||
        (ctx.composeSelection && !ctx.composeSelection.files.includes(file))
      )
        continue;
      for (const candidate of Object.values(compose.services)) {
        const path = dockerfileFor(file, record(candidate));
        if (path) associated.add(path);
      }
    }
    for (const { file, service, config, activation } of securityServices(ctx)) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const dockerfile = dockerfileFor(file, config);
      if (dockerfile) associated.add(dockerfile);
      if (activation === "unknown") {
        uncertain ||= config["user"] !== undefined || !!dockerfile;
        continue;
      }
      const selected = dockerfile && imageUser(ctx, dockerfile, record(config["build"])["target"]);
      const user = config["user"] ?? (selected || undefined)?.owner;
      if (typeof user === "string" && user.includes("$")) uncertain = true;
      if (!rootUser(user)) continue;
      observations.push({
        file,
        service,
        key: "root",
        potential: true,
        detail:
          config["read_only"] === true
            ? "The service explicitly runs as root with a read-only root filesystem. The user retains elevated permissions within the container."
            : "The service explicitly selects root as its runtime user.",
        ...(config["user"] === undefined && dockerfile
          ? {
              evidence: [
                { file: dockerfile, detail: "The selected stage supplies the runtime identity." },
              ],
            }
          : {}),
      });
    }
    for (const file of ctx.parsed.dockerfile.keys()) {
      if (associated.has(file)) continue;
      const selected = imageUser(ctx, file, undefined);
      if (selected && rootUser(selected.owner))
        observations.push({
          file,
          line: selected.userFileLine,
          key: "root",
          potential: true,
          detail: "The final Dockerfile stage explicitly selects root as its default runtime user.",
        });
    }
    return incomplete(observations, uncertain);
  },
};

interface Published {
  target: number;
  host: string;
}
export function publishedPort(value: unknown): Published | undefined {
  if (typeof value === "string") {
    const match = /^(?:(\[[\da-f:]+\]|[\d.]+):)?(\d+):(\d+)(?:\/tcp)?$/iu.exec(value);
    if (
      match &&
      Number(match[2]) > 0 &&
      Number(match[2]) <= 65535 &&
      Number(match[3]) > 0 &&
      Number(match[3]) <= 65535
    )
      return { host: match[1]?.replace(/^\[|\]$/gu, "") ?? "", target: Number(match[3]) };
    return;
  }
  const item = record(value);
  const target = item["target"];
  if (
    typeof target === "number" &&
    Number.isInteger(target) &&
    target > 0 &&
    target <= 65535 &&
    item["published"] !== undefined &&
    (item["protocol"] === undefined || item["protocol"] === "tcp")
  ) {
    const host = item["host_ip"] ?? "";
    if (typeof host === "string" && (!host || isIP(host))) return { host, target };
  }
}

export function unrestricted(host: string) {
  return ["0.0.0.0", "::"].includes(host);
}

export function administrationPort(config: Record<string, unknown>) {
  const image =
    typeof config["image"] === "string"
      ? /^(?:(?:docker\.io\/)?library\/)?(adminer|phpmyadmin)(?=[:@]|$)/u.exec(config["image"])?.[1]
      : undefined;
  return image === "adminer" ? 8080 : image === "phpmyadmin" ? 80 : undefined;
}

export const exposureSecurity: DiagnosticRule = {
  id: "SEC-005",
  category: "security",
  title: "Sensitive service exposure or disabled authentication",
  description:
    "Assess explicit sensitive service publication and supported authentication settings.",
  technologies: ["Docker Compose", "PostgreSQL", "MySQL", "MongoDB", "Redis"],
  severity: "warning",
  impact: "Unrestricted host bindings or disabled protections expand access to sensitive services.",
  recommendation:
    "Restrict the host binding and require authenticated access using managed credentials.",
  verification:
    "Review effective port bindings and authentication declarations without probing a live service.",
  applies: (ctx) => ctx.compose.size > 0,
  evaluate(ctx) {
    const findings: Observation[] = [];
    let uncertain = false;
    for (const { file, service, config, activation, compose } of securityServices(ctx)) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const image = config["image"];
      const normalized =
        typeof image === "string" && /^(?:docker\.io\/)?valkey\/valkey(?=[:@]|$)/u.test(image)
          ? { ...config, image: image.replace(/^(?:docker\.io\/)?valkey\//u, "") }
          : config;
      const vendor = database(normalized);
      const targetPort = vendor?.port ?? administrationPort(config);
      if (!targetPort) continue;
      if (activation === "unknown") {
        uncertain ||= config["ports"] !== undefined;
        continue;
      }
      const ports = Array.isArray(config["ports"]) ? config["ports"] : [];
      const parsed = ports.map(publishedPort);
      uncertain ||= ports.some(
        (entry, index) => typeof entry === "string" && entry.includes("$") && !parsed[index],
      );
      const memberships = networks(config);
      const declaredNetworks = memberships.map((name) => record(compose.networks?.[name]));
      const internalOnly =
        declaredNetworks.length > 0 && declaredNetworks.every((net) => net["internal"] === true);
      const explicitDefault =
        declaredNetworks.length > 0 &&
        declaredNetworks.every((net) =>
          unrestricted(
            String(record(net["driver_opts"])["com.docker.network.bridge.host_binding_ipv4"] ?? ""),
          ),
        );
      if (
        parsed.some(
          (entry) =>
            entry?.target === targetPort &&
            (unrestricted(entry.host) || (!entry.host && explicitDefault)),
        )
      )
        findings.push({
          file,
          service,
          key: "host-publish",
          potential: true,
          detail: internalOnly
            ? "A sensitive service on internal Compose networks also declares an unrestricted host port binding."
            : "A sensitive service port declares an unrestricted host address. Effective external reachability depends on deployment controls.",
        });
      const env = new Map(environmentMapping(config["environment"]));
      const command = strings(config["command"]);
      const tmpfs = strings(config["tmpfs"]);
      const fresh =
        tmpfs.length > 0 &&
        ![
          "volumes",
          "volumes_from",
          "secrets",
          "configs",
          "env_file",
          "build",
          "entrypoint",
          "extends",
        ].some((field) => Object.hasOwn(config, field));
      const insecure =
        (vendor?.family === "postgres" &&
          fresh &&
          tmpfs.includes("/var/lib/postgresql/data") &&
          env.get("POSTGRES_HOST_AUTH_METHOD") === "trust" &&
          !config["command"]) ||
        (vendor?.family === "mysql" &&
          fresh &&
          tmpfs.includes("/var/lib/mysql") &&
          ["MYSQL_ALLOW_EMPTY_PASSWORD", "MARIADB_ALLOW_EMPTY_ROOT_PASSWORD"].some((field) =>
            ["yes", "true", "1"].includes(String(env.get(field))),
          ) &&
          !config["command"]) ||
        (vendor?.family === "mongo" &&
          command[0] === "mongod" &&
          command.includes("--noauth") &&
          !command.includes("--auth") &&
          !command.includes("--config") &&
          !config["entrypoint"]) ||
        (vendor?.family === "redis" &&
          ["redis-server", "valkey-server"].includes(command[0] ?? "") &&
          command.some(
            (part, index) => part === "--protected-mode" && command[index + 1] === "no",
          ) &&
          !config["entrypoint"]);
      if (insecure)
        findings.push({
          file,
          service,
          key: "explicit-auth",
          potential: true,
          detail:
            "The selected configuration explicitly permits missing authentication or disables a database access protection.",
        });
    }
    return incomplete(findings, uncertain);
  },
};
