import { posix } from "node:path";
import { literalPath, record } from "./context.js";
import { networks, proxyConfigs } from "./linked.js";
import {
  administrationPort,
  publishedPort,
  securityServices,
  unrestricted,
} from "./infrastructure-security.js";
import type { DiagnosticRule, Observation } from "./rules.js";

interface Scope {
  kind: string;
  values: Map<string, { value: string; line: number; offset: number }>;
  parent?: Scope;
}

function securityDirectives(text: string) {
  const root: Scope = { kind: "root", values: new Map() };
  let current = root,
    line = 1,
    offset = 0,
    malformed = false;
  const scopes: Scope[] = [root];
  const structural = text.replace(/#[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gu, (token) =>
    token.replace(/[^\r\n]/gu, " "),
  );
  for (const match of structural.matchAll(/([^{};]*)([{};])/gu)) {
    const raw = match[1] ?? "";
    const count = (raw.match(/\n/gu) ?? []).length;
    const directive = raw.trim();
    const first = directive.split(/\s/u, 1)[0] ?? "";
    const at = line + (raw.match(/^\s*/u)?.[0].match(/\n/gu) ?? []).length;
    line += count;
    offset = match.index + match[0].length;
    if (match[2] === "{") {
      current = { kind: first, values: new Map(), parent: current };
      if (scopes.push(current) > 256) return;
    } else if (match[2] === "}") {
      if (!current.parent || directive) {
        malformed = true;
        break;
      }
      current = current.parent;
    } else if (first) {
      // Includes and duplicate relevant directives prevent a reliable effective scope.
      if (first === "include") malformed = true;
      if (
        [
          "proxy_pass",
          "proxy_ssl_verify",
          "ssl_protocols",
          "auth_basic",
          "satisfy",
          "allow",
          "deny",
        ].includes(first)
      ) {
        if (current.values.has(first)) malformed = true;
        const original = text.slice(match.index, match.index + raw.length).trim();
        const argument =
          first === "auth_basic"
            ? original.slice(first.length).trim()
            : directive.slice(first.length).trim();
        if (!argument) malformed = true;
        current.values.set(first, { value: argument, line: at, offset });
      }
    }
  }
  return malformed || current !== root || structural.slice(offset).trim() ? undefined : scopes;
}

function inherited(
  scope: Scope,
  key: string,
): { value: string; line: number; offset: number } | undefined {
  return scope.values.get(key) ?? (scope.parent && inherited(scope.parent, key));
}

export const proxySecurity: DiagnosticRule = {
  id: "SEC-006",
  category: "security",
  title: "Unsafe explicit Nginx security configuration",
  description: "Assess effective literal TLS, access control and sensitive proxy publication.",
  technologies: ["Docker Compose", "Nginx"],
  severity: "warning",
  impact:
    "Explicit proxy settings can reduce authentication, transport verification or network isolation.",
  recommendation:
    "Keep upstream verification enabled and restrict authentication exceptions and public listeners.",
  verification:
    "Inspect the selected Nginx server and location directives and effective host bindings.",
  applies: (ctx) => ctx.compose.size > 0,
  async evaluate(ctx) {
    let incomplete = false;
    const observations: Observation[] = [];
    for (const { file, service, config, activation, compose } of securityServices(ctx)) {
      ctx.scan.cancellationToken.throwIfCancelled();
      if (!/^(?:docker\.io\/library\/)?nginx(?=[:@]|$)/u.test(String(config["image"]))) continue;
      const ports = Array.isArray(config["ports"]) ? config["ports"] : [];
      const exposed = ports.some((port) => {
        const binding = publishedPort(port);
        return binding && [80, 443].includes(binding.target) && unrestricted(binding.host);
      });
      for (const source of proxyConfigs(config)) {
        if (activation !== "active") {
          incomplete = true;
          continue;
        }
        const path = literalPath(posix.dirname(file), source);
        const text = path && (await ctx.text(path));
        if (!path || text === undefined) {
          incomplete = true;
          continue;
        }
        const scopes = securityDirectives(text);
        if (!scopes) {
          incomplete = true;
          continue;
        }
        const emitted = new Set<string>();
        const add = (line: number, key: string, detail: string) => {
          const slot = key + ":" + line;
          if (emitted.has(slot)) return;
          emitted.add(slot);
          observations.push({
            file: path,
            line,
            service,
            key,
            potential: true,
            detail,
            evidence: [
              { file, detail: "The effective Compose service mounts this proxy configuration." },
            ],
          });
        };
        for (const scope of scopes) {
          const route = scope.values.get("proxy_pass");
          const verify = inherited(scope, "proxy_ssl_verify");
          if (
            route &&
            /^https:\/\/[\w.-]+(?::\d+)?(?:\/[^$]*)?$/u.test(route.value) &&
            verify?.value === "off"
          )
            add(
              verify.line,
              "tls-verification",
              "The effective HTTPS upstream explicitly disables certificate verification.",
            );
          const tls = scope.values.get("ssl_protocols");
          if (tls && /(?:^|\s)(?:SSLv2|SSLv3|TLSv1|TLSv1\.0|TLSv1\.1)(?=\s|$)/u.test(tls.value))
            add(
              tls.line,
              "tls-protocol",
              "The declared TLS policy explicitly enables an obsolete protocol.",
            );
          const auth = scope.values.get("auth_basic");
          if (
            route &&
            auth?.value === "off" &&
            scope.parent &&
            /^(?:"[^"]+"|'[^']+'|[\w.-]+)$/u.test(
              inherited(scope.parent, "auth_basic")?.value ?? "",
            ) &&
            inherited(scope.parent, "auth_basic")?.value !== "off"
          )
            add(
              auth.line,
              "authentication-override",
              "A proxy location explicitly disables authentication inherited from its enclosing configuration.",
            );
          const allow = scope.values.get("allow"),
            deny = scope.values.get("deny");
          if (
            route &&
            allow?.value === "all" &&
            inherited(scope, "satisfy")?.value === "any" &&
            inherited(scope, "auth_basic")?.value &&
            inherited(scope, "auth_basic")?.value !== "off"
          )
            add(
              allow.line,
              "satisfy-bypass",
              "The effective access policy allows all addresses to satisfy access without the configured authentication.",
            );
          if (
            route &&
            allow?.value === "all" &&
            deny?.value === "all" &&
            allow.offset < deny.offset
          )
            add(
              allow.line,
              "access-precedence",
              "An unrestricted allow directive precedes and masks the following deny directive.",
            );
          const upstream = route && /^(https?):\/\/([\w.-]+)(?::(\d+))?(?:\/|$)/u.exec(route.value);
          const host = upstream?.[2];
          const target = host ? record(compose.services[host]) : {};
          if (
            exposed &&
            route &&
            upstream &&
            host &&
            administrationPort(target) ===
              Number(upstream[3] ?? (upstream[1] === "https" ? 443 : 80)) &&
            !Object.hasOwn(target, "network_mode") &&
            networks(config).some((name) => networks(target).includes(name)) &&
            (!inherited(scope, "auth_basic") || inherited(scope, "auth_basic")?.value === "off") &&
            !inherited(scope, "deny")
          )
            add(
              route.line,
              "sensitive-upstream",
              "An unrestricted proxy listener routes to a recognized database administration interface without a visible access restriction.",
            );
        }
      }
    }
    return incomplete
      ? {
          observations,
          incomplete: true,
          reasonCode: "unsupported-syntax" as const,
          reason: "Some mounted Nginx security settings could not be resolved.",
        }
      : observations;
  },
};
