import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { serviceActivation } from "./compose-selection.js";
import { networks } from "./linked.js";
import type { DiagnosticRule, Observation } from "./rules.js";
import { databaseSourceApplies, inspectDatabaseSources } from "./database-source.js";

const families = {
  postgres: { family: "postgres", port: 5432, probe: "pg_isready" },
  mysql: { family: "mysql", port: 3306, probe: "mysqladmin" },
  mariadb: { family: "mysql", port: 3306, probe: "mysqladmin" },
  mongo: { family: "mongo", port: 27017, probe: "mongosh" },
  redis: { family: "redis", port: 6379, probe: "redis-cli" },
  valkey: { family: "redis", port: 6379, probe: "redis-cli" },
} as const;

export function database(config: Record<string, unknown>) {
  const image = config["image"];
  if (typeof image !== "string") return;
  const name =
    /^(?:(?:docker\.io\/)?library\/)?(postgres|mysql|mariadb|mongo|redis|valkey)(?=[:@]|$)/u.exec(
      image,
    )?.[1];
  if (name && Object.hasOwn(families, name)) return families[name as keyof typeof families];
}

function bindings(value: unknown): Record<string, unknown> {
  if (!Array.isArray(value)) return record(value);
  return Object.fromEntries(
    value.flatMap<[string, string | null]>((item: unknown) => {
      if (typeof item !== "string") return [];
      const equals = item.indexOf("=");
      return equals < 0 ? [[item, null]] : [[item.slice(0, equals), item.slice(equals + 1)]];
    }),
  );
}

const uriNames = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "MYSQL_URL",
  "MONGO_URL",
  "MONGODB_URI",
  "REDIS_URL",
  "VALKEY_URL",
  "SUPABASE_URL",
];

const splitEndpoints = [
  ["PGHOST", "PGPORT", "postgres"],
  ["MYSQL_HOST", "MYSQL_PORT", "mysql"],
  ["MONGO_HOST", "MONGO_PORT", "mongodb"],
  ["REDIS_HOST", "REDIS_PORT", "redis"],
] as const;

function endpoints(config: Record<string, unknown>) {
  const env = bindings(config["environment"]);
  const result = uriNames.flatMap((key) =>
    Object.hasOwn(env, key) ? [[key, env[key]] as const] : [],
  );
  // Explicit URI configuration takes precedence over separate coordinates.
  if (result.length) return result;
  for (const [host, port, protocol] of splitEndpoints) {
    if (!Object.hasOwn(env, host)) continue;
    const value = env[host];
    const selected = env[port];
    result.push([
      host,
      typeof value === "string" &&
      /^(?:[\w.-]+|\[[\da-f:]+\])$/iu.test(value) &&
      (selected === undefined || /^\d+$/u.test(String(selected)))
        ? protocol + "://" + value + (selected === undefined ? "" : ":" + String(selected))
        : undefined,
    ]);
  }
  return result;
}

function parseConnection(value: string) {
  const scheme =
    /^(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|valkey):\/\//u.exec(value)?.[1];
  if (!scheme)
    return { state: /^(?:sqlite|file|https?):/u.test(value) ? "external" : "unsupported" } as const;
  if (/\$|\s|%(?![\da-f]{2})/iu.test(value)) return { state: "unsupported" } as const;
  const authority = value.slice(scheme.length + 3).split(/[/?#]/u, 1)[0] ?? "";
  const hosts = authority.slice(authority.lastIndexOf("@") + 1).split(",");
  if (hosts.length > 8 || scheme === "mongodb+srv") return { state: "external" } as const;
  const destinations = hosts.map((address) =>
    /^(\[[\da-f:]+\]|[\w.-]+)(?::(\d+))?$/iu.exec(address),
  );
  if (
    destinations.some(
      (address) => !address || (address[2] && (+address[2] < 1 || +address[2] > 65535)),
    )
  )
    return { state: "malformed" } as const;
  if (destinations.length !== 1) return { state: "unsupported" } as const;
  const match = destinations[0]!;
  const family = scheme.startsWith("postgres")
    ? "postgres"
    : scheme.startsWith("mongo")
      ? "mongo"
      : ["mysql", "mariadb"].includes(scheme)
        ? "mysql"
        : "redis";
  return {
    state: "literal",
    family,
    host: match[1]!.toLowerCase(),
    port: match[2] ? Number(match[2]) : undefined,
  } as const;
}

function relation(
  ctx: DiagnosticContext,
  file: string,
  source: string,
  target: string,
  kind: "database-connection" | "cache-connection" | "service-readiness" | "service-healthcheck",
  state: "resolved" | "contradictory" | "incomplete",
  field: string,
) {
  const from = ctx.relationships.component("compose-service", file, source, ctx.owner(file));
  const to = ctx.relationships.component(
    kind === "service-healthcheck" ? "healthcheck" : "compose-service",
    file,
    target,
    ctx.owner(file),
  );
  if (from && to)
    ctx.relationships.relate(
      kind,
      from,
      to,
      state,
      state === "contradictory"
        ? "incompatible"
        : state === "incomplete"
          ? "unreadable-evidence"
          : "observed",
      field,
    );
}

function outcome(observations: Observation[], incomplete: boolean) {
  return incomplete
    ? {
        observations,
        incomplete: true as const,
        reasonCode: "unsupported-syntax" as const,
        reason:
          "Some database or readiness evidence depends on unresolved deployment configuration.",
      }
    : observations;
}

function knownNetworks(config: Record<string, unknown>) {
  if (["network_mode", "extends", "links", "extra_hosts"].some((key) => Object.hasOwn(config, key)))
    return;
  const listed = networks(config);
  return listed.length && listed.every((name) => /^[\w.-]+$/u.test(name)) ? listed : undefined;
}

export function internalPort(config: Record<string, unknown>) {
  if (
    ["command", "entrypoint", "build", "volumes", "configs", "extends"].some((key) =>
      Object.hasOwn(config, key),
    )
  )
    return;
  const family = database(config);
  const env = bindings(config["environment"]);
  if (Object.keys(env).some((key) => /(?:^|_)PORT$/u.test(key))) return;
  return family?.port;
}

export const databaseConnectionRule: DiagnosticRule = {
  id: "DB-003",
  category: "database",
  title: "Database connection conflicts with the selected Compose service",
  description:
    "Compare supported inline database endpoints with explicit Compose topology and database family.",
  technologies: ["Docker Compose", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Valkey"],
  severity: "warning",
  impact: "The selected application may fail to reach its database or cache.",
  recommendation:
    "Verify the effective provisioning, service name, protocol and container listener port.",
  applies: (ctx) =>
    databaseSourceApplies(ctx) ||
    [...ctx.compose.values()].some(({ services }) =>
      Object.values(services).some((raw) => endpoints(record(raw)).length > 0),
    ),
  evaluate: async (ctx) => {
    let incomplete = false;
    const observations: Observation[] = [];
    for (const [file, compose] of ctx.compose)
      for (const [service, raw] of Object.entries(compose.services)) {
        ctx.scan.cancellationToken.throwIfCancelled();
        const config = record(raw);
        const configured = endpoints(config);
        if (!configured.length) continue;
        const active = serviceActivation(config, ctx.composeSelection?.profiles);
        if (active !== "active") {
          incomplete ||= active === "unknown";
          continue;
        }
        const sourceNetworks = knownNetworks(config);
        if (!sourceNetworks) {
          incomplete = true;
          continue;
        }
        for (const [key, value] of configured) {
          if (typeof value !== "string" || !value) {
            incomplete = true;
            continue;
          }
          const endpoint = parseConnection(value);
          let detail: string | undefined;
          if (endpoint.state === "malformed")
            detail = "A selected database connection URI has invalid literal endpoint syntax.";
          else if (endpoint.state === "external") continue;
          else if (endpoint.state !== "literal") {
            incomplete = true;
            continue;
          } else {
            const loopback = /^(?:localhost|\[::1\]|127(?:\.\d{1,3}){3})$/iu.test(endpoint.host);
            const dependencies = Array.isArray(config["depends_on"])
              ? (config["depends_on"] as unknown[])
              : Object.keys(record(config["depends_on"]));
            const candidates = Object.entries(compose.services).filter(([name, rawDb]) => {
              if (name === service) return false;
              const db = record(rawDb);
              if (
                !database(db) ||
                serviceActivation(db, ctx.composeSelection?.profiles) !== "active"
              )
                return false;
              if (loopback)
                return dependencies.includes(name) && database(db)?.family === endpoint.family;
              return (
                name === endpoint.host ||
                knownNetworks(db)?.some(
                  (network) =>
                    sourceNetworks.includes(network) &&
                    Array.isArray(record(record(db["networks"])[network])["aliases"]) &&
                    (record(record(db["networks"])[network])["aliases"] as unknown[]).includes(
                      endpoint.host,
                    ),
                )
              );
            });
            if (!candidates.length) {
              incomplete ||= loopback;
              continue;
            }
            if (candidates.length !== 1) {
              incomplete = true;
              continue;
            }
            const [target, rawDb] = candidates[0]!;
            const db = record(rawDb);
            const targetNetworks = knownNetworks(db);
            if (!targetNetworks) {
              incomplete = true;
              continue;
            }
            const disjoint = !sourceNetworks.some((network) => targetNetworks.includes(network));
            const explicit = [...sourceNetworks, ...targetNetworks].every((name) => {
              const network = record(compose.networks?.[name]);
              return (
                Object.hasOwn(compose.networks ?? {}, name) &&
                !network["external"] &&
                !network["name"] &&
                (!network["driver"] || network["driver"] === "bridge")
              );
            });
            const targetPort = internalPort(db);
            detail = loopback
              ? "The configured loopback endpoint cannot name the separate required database container."
              : disjoint && explicit
                ? "The application and database service have explicitly disjoint Compose networks."
                : database(db)?.family !== endpoint.family
                  ? "The connection protocol conflicts with the selected database image family."
                  : endpoint.port !== undefined && targetPort && endpoint.port !== targetPort
                    ? "The literal database endpoint conflicts with the standard internal port of the selected image."
                    : undefined;
            const unresolved = !detail && (disjoint || !targetPort);
            incomplete ||= unresolved;
            relation(
              ctx,
              file,
              service,
              target,
              endpoint.family === "redis" ? "cache-connection" : "database-connection",
              detail ? "contradictory" : unresolved ? "incomplete" : "resolved",
              key,
            );
          }
          if (detail) observations.push({ file, service, key, potential: true, detail });
        }
      }
    if (databaseSourceApplies(ctx)) {
      const source = await inspectDatabaseSources(ctx);
      observations.push(...source.observations);
      incomplete ||= source.incomplete;
    }
    return outcome(observations, incomplete);
  },
};

function probeConflict(config: Record<string, unknown>) {
  const vendor = database(config);
  const test = record(config["healthcheck"])["test"];
  if (
    !vendor ||
    !Array.isArray(test) ||
    !test.every((part) => typeof part === "string") ||
    test[0] !== "CMD"
  )
    return;
  const [, tool, ...args] = test as string[];
  if (tool !== vendor.probe && Object.values(families).some(({ probe }) => probe === tool))
    return "The required healthcheck invokes a client for a different database image family.";
  if (tool !== vendor.probe) return;
  if (args.some((arg) => /^(?:-h|--host|--uri)(?:=|$)/u.test(arg))) return;
  const short = tool === "mysqladmin" ? "-P" : tool === "mongosh" ? "" : "-p";
  for (const [index, arg] of args.entries()) {
    const raw =
      arg === "--port" || (short && arg === short)
        ? args[index + 1]
        : arg.startsWith("--port=")
          ? arg.slice(7)
          : undefined;
    if (raw === undefined || !/^\d+$/u.test(raw)) continue;
    const selected = Number(raw);
    const expected = internalPort(config);
    if (expected && selected >= 1 && selected <= 65535 && selected !== expected)
      return "The required database healthcheck targets a different port from the selected image's standard internal listener.";
  }
}

function requiredDependencies(value: unknown) {
  return Array.isArray(value)
    ? value.flatMap((name) =>
        typeof name === "string" ? [{ name, condition: "service_started" }] : [],
      )
    : Object.entries(record(value)).flatMap(([name, raw]) => {
        const options = record(raw);
        return options["required"] === false
          ? []
          : [{ name, condition: options["condition"] ?? "service_started" }];
      });
}

function migrationCommand(ctx: DiagnosticContext, file: string, config: Record<string, unknown>) {
  if (config["entrypoint"] !== undefined || config["extends"] !== undefined) return false;
  const command = config["command"];
  let tokens =
    typeof command === "string" && /^[\w ./:@-]+$/u.test(command)
      ? command.trim().split(/\s+/u)
      : Array.isArray(command) &&
          command.every((token) => typeof token === "string" && /^[\w./:@-]+$/u.test(token))
        ? command
        : [];
  if (tokens[0] === "npm" && tokens[1] === "run" && tokens.length === 3) {
    const build = config["build"];
    const root = literalPath(
      posix.dirname(file),
      typeof build === "string" ? build : record(build)["context"],
    );
    if (!root || ["volumes", "working_dir"].some((field) => Object.hasOwn(config, field)))
      return false;
    const scripts = record(
      record(ctx.parsed.json.get(posix.join(root, "package.json")))["scripts"],
    );
    const seen = new Set<string>();
    while (tokens[0] === "npm" && tokens[1] === "run" && tokens.length === 3) {
      const name = tokens[2] as string;
      const script = scripts[name];
      if (
        seen.size >= 4 ||
        seen.has(name) ||
        typeof script !== "string" ||
        !/^[\w ./:@-]+$/u.test(script) ||
        Object.hasOwn(scripts, "pre" + name) ||
        Object.hasOwn(scripts, "post" + name)
      )
        return false;
      seen.add(name);
      tokens = script.trim().split(/\s+/u);
    }
  }
  return /^(?:(?:npx |npm exec -- )?(?:prisma migrate deploy|sequelize(?:-cli)? db:migrate)|alembic upgrade head|python3? manage\.py migrate)$/u.test(
    tokens.join(" "),
  );
}

export const serviceReadinessRule: DiagnosticRule = {
  id: "DB-004",
  category: "database",
  title: "Compose service readiness requirement conflicts with the selected deployment",
  description:
    "Check explicit readiness dependencies, disabled local database probes and dependency cycles.",
  technologies: ["Docker Compose"],
  severity: "warning",
  impact: "The declared dependency condition may prevent the application from starting.",
  recommendation:
    "Align the dependency condition with the effective healthcheck or completion contract.",
  applies: (ctx) =>
    [...ctx.compose.values()].some(({ services }) =>
      Object.values(services).some((raw) => Object.hasOwn(record(raw), "depends_on")),
    ),
  evaluate: (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const [file, compose] of ctx.compose) {
      const names = Object.keys(compose.services).sort();
      const active = new Set(
        names.filter(
          (name) =>
            serviceActivation(record(compose.services[name]), ctx.composeSelection?.profiles) ===
            "active",
        ),
      );
      const edges = new Map<string, string[]>();
      const migrations = new Set(
        [...active].filter((name) => migrationCommand(ctx, file, record(compose.services[name]))),
      );
      let edgeCount = 0;
      for (const service of active) {
        ctx.scan.cancellationToken.throwIfCancelled();
        const config = record(compose.services[service]);
        const required = requiredDependencies(config["depends_on"]);
        edgeCount += required.length;
        if (edgeCount > 4096) {
          incomplete = true;
          break;
        }
        edges.set(
          service,
          required.filter(({ name }) => active.has(name)).map(({ name }) => name),
        );
        for (const { name, condition } of required) {
          if (!active.has(name)) {
            if (
              ctx.composeSelection?.profiles !== undefined &&
              ctx.composeSelection.files.some((path) => {
                const original = ctx.parsed.compose.get(path)?.services[name];
                return (
                  serviceActivation(record(original), ctx.composeSelection?.profiles) === "inactive"
                );
              })
            )
              observations.push({
                file,
                service,
                key: name + ":profile",
                potential: true,
                detail: "A required dependency is inactive in the selected profiles.",
              });
            continue;
          }
          const target = record(compose.services[name]);
          if (condition !== "service_completed_successfully" && migrations.has(name))
            observations.push({
              file,
              service,
              key: name + ":migration",
              potential: true,
              detail:
                "The required dependency runs a migration command, but this condition does not wait for successful completion.",
            });
          const check = record(target["healthcheck"]);
          const test = check["test"];
          const disabled = check["disable"] === true || (Array.isArray(test) && test[0] === "NONE");
          const missing =
            target["healthcheck"] === undefined &&
            !!database(target) &&
            target["build"] === undefined;
          const conflict = condition === "service_healthy" ? probeConflict(target) : undefined;
          const migrationRace =
            migrations.has(service) &&
            !!database(target) &&
            !!test &&
            !disabled &&
            condition === "service_started";
          const mismatch = condition === "service_healthy" && (disabled || missing || !!conflict);
          relation(
            ctx,
            file,
            service,
            name,
            "service-readiness",
            mismatch || migrationRace ? "contradictory" : "resolved",
            typeof condition === "string" &&
              ["service_started", "service_healthy", "service_completed_successfully"].includes(
                condition,
              )
              ? condition
              : "depends_on",
          );
          if (test && !disabled)
            relation(ctx, file, name, name, "service-healthcheck", "resolved", "healthcheck");
          if (migrationRace)
            observations.push({
              file,
              service,
              key: name + ":migration-health",
              potential: true,
              detail:
                "The migration depends on a database with a declared healthcheck, but its startup condition does not wait for health.",
            });
          if (mismatch)
            observations.push({
              file,
              service,
              key: name + ":health",
              potential: true,
              detail: disabled
                ? "The required healthy dependency explicitly disables its healthcheck."
                : (conflict ??
                  "The required healthy database dependency has no healthcheck in the inspected Compose configuration."),
            });
        }
      }
      // Bounded iterative DFS. A back edge establishes an explicit cycle.
      if (edgeCount > 4096 || names.length > 512) {
        incomplete = true;
        continue;
      }
      const visited = new Set<string>();
      const visiting = new Set<string>();
      for (const start of active) {
        if (visited.has(start)) continue;
        const stack = [{ name: start, children: (edges.get(start) ?? [])[Symbol.iterator]() }];
        visiting.add(start);
        while (stack.length) {
          ctx.scan.cancellationToken.throwIfCancelled();
          const top = stack.at(-1)!;
          const next = top.children.next();
          if (next.done) {
            visiting.delete(top.name);
            visited.add(top.name);
            stack.pop();
            continue;
          }
          if (visiting.has(next.value)) {
            const members = stack
              .slice(stack.findIndex(({ name }) => name === next.value))
              .map(({ name }) => name)
              .sort();
            observations.push({
              file,
              service: members[0]!,
              key: "cycle:" + members.join(","),
              potential: true,
              detail: "The selected Compose dependencies declare a startup cycle.",
            });
          } else if (!visited.has(next.value)) {
            visiting.add(next.value);
            stack.push({
              name: next.value,
              children: (edges.get(next.value) ?? [])[Symbol.iterator](),
            });
          }
        }
      }
    }
    return outcome(observations, incomplete);
  },
};
