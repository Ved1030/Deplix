import { posix } from "node:path";
import { resolveListener } from "./application-network.js";
import { serviceActivation } from "./compose-selection.js";
import { literalPath, record } from "./context.js";
import { networks, proxyConfigs } from "./linked.js";
import type { DiagnosticRule, Observation } from "./rules.js";

interface Destination {
  hostname: string;
  port: number;
  line: number;
  upstream?: string;
}

function destinations(text: string): { routes: Destination[]; unresolved: boolean } {
  // Split structural Nginx directives without treating comment text as routing.
  // Quoted and dynamic targets are left to the runtime configuration.
  const clean = text.replace(/#[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gu, (token) =>
    token.replace(/[^\r\n]/gu, " "),
  );
  const blocks = new Map<string, Array<{ hostname: string; port: number }>>();
  for (const match of clean.matchAll(/(?:^|[\s;{}])upstream\s+([\w-]+)\s*\{([^{}]*)\}/gu)) {
    const entries = [...(match[2] ?? "").matchAll(/(?:^|[;\s])server\s+([\w.-]+):(\d+)(?=\s|;)/gu)];
    const count = [...(match[2] ?? "").matchAll(/(?:^|[;\s])server\s+/gu)].length;
    if (count !== entries.length || blocks.has(match[1]!)) {
      blocks.set(match[1]!, []);
      continue;
    }
    blocks.set(
      match[1]!,
      entries.map((entry) => ({ hostname: entry[1]!, port: Number(entry[2]) })),
    );
  }
  const routes: Destination[] = [];
  let unresolved = false;
  for (const match of clean.matchAll(/(?:^|[\s;{}])proxy_pass\s+([^;{}\s]+)\s*;/gu)) {
    const url = /^https?:\/\/([\w.-]+)(?::(\d+))?(?:\/[^$]*)?$/u.exec(match[1] ?? "");
    if (!url?.[1]) {
      unresolved = true;
      continue;
    }
    const line = clean.slice(0, match.index + match[0].indexOf("proxy_pass")).split("\n").length;
    const named = blocks.get(url[1]);
    if (named && !url[2]) {
      if (named.length !== 1) {
        unresolved = true;
        continue;
      }
      routes.push({ ...named[0]!, line, upstream: url[1] });
    } else if (url[2]) routes.push({ hostname: url[1], port: Number(url[2]), line });
  }
  return {
    routes: routes.filter(({ port }) => Number.isInteger(port) && port > 0 && port <= 65535),
    unresolved,
  };
}

function topology(config: Record<string, unknown>) {
  if (["extends", "network_mode", "links", "extra_hosts"].some((key) => Object.hasOwn(config, key)))
    return;
  const value = config["networks"];
  if (
    value !== undefined &&
    (typeof value !== "object" ||
      value === null ||
      (Array.isArray(value) && !value.every((name) => typeof name === "string")))
  )
    return;
  const memberships = networks(config);
  if (!memberships.length || !memberships.every((name) => /^[\w.-]+$/u.test(name))) return;
  return memberships;
}

function hasAlias(config: Record<string, unknown>, network: string, host: string) {
  const aliases = record(record(config["networks"])[network])["aliases"];
  return Array.isArray(aliases) && aliases.includes(host);
}

export const proxyTopologyRule: DiagnosticRule = {
  id: "PROXY-003",
  title: "Container proxy route conflicts with its Compose application destination",
  description:
    "Trace literal Nginx routes to an unambiguous application service and inspect shared networks and listener evidence.",
  technologies: ["Docker Compose", "Nginx"],
  category: "proxy",
  severity: "warning",
  impact: "The configured proxy route may not reach the intended application endpoint.",
  recommendation:
    "Verify the selected network membership, proxy destination and internal application listener.",
  applies: (ctx) =>
    [...ctx.compose.values()].some(({ services }) =>
      Object.values(services).some((raw) => {
        const config = record(raw);
        return (
          typeof config["image"] === "string" &&
          /^(?:docker\.io\/library\/)?nginx(?=[:@]|$)/u.test(config["image"]) &&
          proxyConfigs(config, true).length > 0
        );
      }),
    ),
  evaluate: async (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const [file, compose] of ctx.compose) {
      for (const [proxy, value] of Object.entries(compose.services)) {
        ctx.scan.cancellationToken.throwIfCancelled();
        const config = record(value);
        if (
          typeof config["image"] !== "string" ||
          !/^(?:docker\.io\/library\/)?nginx(?=[:@]|$)/u.test(config["image"])
        )
          continue;
        const active = serviceActivation(config, ctx.composeSelection?.profiles);
        if (active !== "active") continue;
        const hostProxy = config["network_mode"] === "host";
        const sourceNetworks = hostProxy ? [] : topology(config);
        if (!sourceNetworks) continue;
        for (const path of proxyConfigs(config, true)) {
          const source = literalPath(posix.dirname(file), path);
          const text = source && (await ctx.text(source));
          if (!source || text === undefined) {
            incomplete = true;
            continue;
          }
          const parsed = destinations(text);
          incomplete ||= parsed.unresolved;
          for (const route of parsed.routes) {
            const proxyLoopback = /^(?:localhost|127(?:\.\d{1,3}){3})$/iu.test(route.hostname);
            const hostname = proxyLoopback && route.upstream ? route.upstream : route.hostname;
            const matches = Object.entries(compose.services).flatMap(([name, raw]) => {
              if (name === proxy) return [];
              const candidate = record(raw);
              const targetNetworks = topology(candidate);
              if (
                !targetNetworks ||
                serviceActivation(candidate, ctx.composeSelection?.profiles) !== "active"
              )
                return [];
              const shared = targetNetworks.filter((network) => sourceNetworks.includes(network));
              const direct = name === hostname;
              return direct ||
                shared.some((network) => !proxyLoopback && hasAlias(candidate, network, hostname))
                ? [{ name, candidate, shared, targetNetworks }]
                : [];
            });
            if (matches.length > 1 || (!matches.length && route.upstream)) {
              incomplete = true;
              continue;
            }
            const match = matches[0];
            if (!match) continue;
            if (hostProxy) {
              // A literal named loopback route can be compared with a single
              // loopback-accessible published mapping of that named service.
              const ports = match.candidate["ports"];
              const mapping =
                Array.isArray(ports) && ports.length === 1 && typeof ports[0] === "string"
                  ? /^(?:(?:127\.0\.0\.1|0\.0\.0\.0):)?(\d+):(\d+)(?:\/tcp)?$/u.exec(ports[0])
                  : undefined;
              if (
                proxyLoopback &&
                route.upstream &&
                mapping &&
                Number(mapping[2]) === route.port &&
                Number(mapping[1]) !== route.port
              ) {
                observations.push({
                  file: source,
                  line: route.line,
                  service: match.name,
                  key: file + ":" + proxy,
                  potential: true,
                  detail:
                    "The host-networked proxy uses the container port instead of the service's published host port.",
                  evidence: [
                    {
                      file,
                      detail: "Compose publishes the named service on a different host port.",
                    },
                  ],
                });
              } else if (!proxyLoopback || !mapping) incomplete = true;
              continue;
            }
            const { name, candidate, shared, targetNetworks } = match;
            const explicitlyNamed =
              Object.hasOwn(config, "networks") &&
              Object.hasOwn(candidate, "networks") &&
              [...sourceNetworks, ...targetNetworks].every((network) => {
                const definition = record(record(compose.networks)[network]);
                return (
                  Object.hasOwn(compose.networks ?? {}, network) &&
                  !definition["external"] &&
                  !definition["name"] &&
                  (!definition["driver"] || definition["driver"] === "bridge")
                );
              });
            const disjoint = !shared.length && explicitlyNamed;
            // Direct port mappings of image-only services are already covered by PROXY-002.
            const main =
              shared.length || !route.upstream
                ? await resolveListener(ctx, file, candidate, ctx.composeSelection?.files.slice(1))
                : undefined;
            if (!route.upstream && !main) continue;
            if (!disjoint && !shared.length) {
              incomplete = true;
              continue;
            }
            if (!disjoint && !main) {
              incomplete = true;
              continue;
            }
            const listener = main?.listener;
            const loopback =
              listener && /^(?:localhost|::1|127(?:\.\d{1,3}){3})$/iu.test(listener.host ?? "");
            const oldPorts = candidate["ports"];
            const historical =
              !route.upstream &&
              Array.isArray(oldPorts) &&
              oldPorts.length === 1 &&
              typeof oldPorts[0] === "string" &&
              new RegExp("^" + route.port + ":(\\d+)(?:/tcp)?$", "u").test(oldPorts[0]);
            const detail =
              proxyLoopback && shared.length && listener && route.port === listener.port
                ? "The named Nginx upstream uses the proxy container's loopback address for a separate application service."
                : disjoint
                  ? "The proxy and its intended application have disjoint, explicitly declared Compose networks."
                  : loopback
                    ? "The destination application listens on loopback inside its own container."
                    : listener && route.port !== listener.port && !historical
                      ? "The Nginx upstream uses a port different from the selected application listener."
                      : undefined;
            const owner = ctx.owner(file);
            const from = ctx.relationships.component(
              "source",
              source,
              proxy + ":" + route.line,
              owner,
            );
            const to = ctx.relationships.component("compose-service", file, name, owner);
            if (from && to)
              ctx.relationships.relate(
                "proxy-upstream",
                from,
                to,
                detail ? "contradictory" : "resolved",
                detail ? "incompatible" : "observed",
                "proxy_pass",
              );
            if (detail)
              observations.push({
                file: source,
                line: route.line,
                service: name,
                key: file + ":" + proxy,
                potential: true,
                detail,
                ...(main ? { applicationFile: posix.join(main.root, "package.json") } : {}),
                evidence: [
                  { file, detail: "The Compose project selects these services and networks." },
                  ...(main?.evidence ?? []),
                ],
              });
          }
        }
      }
    }
    return incomplete
      ? {
          observations,
          incomplete: true,
          reasonCode: "unsupported-syntax",
          reason:
            "Some proxy routes, addresses or network aliases could not be resolved from the selected static configuration.",
        }
      : observations;
  },
};
