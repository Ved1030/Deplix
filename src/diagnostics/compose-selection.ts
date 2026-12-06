import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";

import type { ComposeParseResult } from "../scanner/types/index.js";

export function serviceActivation(config: Record<string, unknown>, profiles?: readonly string[]) {
  const selected = config["profiles"];
  if (selected === undefined) return "active";
  if (!Array.isArray(selected) || !selected.every((entry) => typeof entry === "string"))
    return "unknown";
  if (!selected.length) return "active";
  if (!profiles) return "unknown";
  return profiles.includes("*") || selected.some((profile) => profiles.includes(profile))
    ? "active"
    : "inactive";
}

function keys(value: unknown, field: "ports" | "volumes") {
  if (!Array.isArray(value)) return;
  const entries = new Map<string, unknown>();
  for (const entry of value) {
    if (typeof entry !== "string") {
      const raw = record(entry);
      if (field === "volumes") {
        const target = raw["target"];
        if (typeof target !== "string" || !/^\/[\w./-]+$/u.test(target)) return;
        entries.set(target, entry);
      } else {
        const { target, published, protocol = "tcp", host_ip: host = "" } = raw;
        if (
          !/^\d+$/u.test(String(target)) ||
          (published !== undefined && !/^\d+$/u.test(String(published))) ||
          !["tcp", "udp"].includes(String(protocol)) ||
          typeof host !== "string" ||
          !/^[\da-f.:]*$/iu.test(host)
        )
          return;
        entries.set(
          JSON.stringify([
            host,
            Number(target),
            published === undefined ? "" : Number(published),
            protocol,
          ]),
          entry,
        );
      }
      continue;
    }
    if (field === "volumes") {
      const target = /^(?:[\w./-]+:)?(\/[\w./-]+)(?::[\w,]+)?$/u.exec(entry)?.[1];
      if (!target) return;
      entries.set(target, entry);
    } else {
      const match = /^(?:(?:(\[[\da-f:]+\]|[\d.]+):)?(\d*):)?(\d+)(?:\/(tcp|udp))?$/iu.exec(entry);
      if (!match) return;
      const [, host, published, target, protocol] = match;
      entries.set(
        JSON.stringify([
          host?.replace(/^\[|\]$/gu, "") ?? "",
          Number(target),
          published ? Number(published) : "",
          protocol ?? "tcp",
        ]),
        entry,
      );
    }
  }
  return entries;
}

function networkMap(value: unknown) {
  if (Array.isArray(value)) {
    if (!value.every((entry) => typeof entry === "string")) return;
    return Object.fromEntries(value.map((entry) => [entry, {}]));
  }
  return value && typeof value === "object" ? record(value) : undefined;
}

function mergeNetworks(before: unknown, after: unknown) {
  const base = networkMap(before);
  const overlay = networkMap(after);
  if (!base || !overlay) return;
  for (const [key, value] of Object.entries(overlay)) {
    const prior = record(base[key]);
    const next = record(value);
    const names = [prior["aliases"], next["aliases"]].flatMap((list) =>
      Array.isArray(list) ? list : [],
    );
    base[key] = { ...prior, ...next, ...(names.length ? { aliases: [...new Set(names)] } : {}) };
  }
  return base;
}

/** Merge only fields whose Compose semantics can be represented without interpreting YAML tags. */
export async function resolveCompose(
  ctx: DiagnosticContext,
): Promise<ReadonlyMap<string, ComposeParseResult> | undefined> {
  const selected = ctx.composeSelection?.files;
  if (!selected) return ctx.parsed.compose;
  if (!selected.length || selected.length > 8 || new Set(selected).size !== selected.length) return;
  const file = selected[0]!;
  const services = new Map<string, Record<string, unknown>>();
  let networks: ComposeParseResult["networks"];
  for (const [index, candidate] of selected.entries()) {
    if (literalPath(".", candidate) !== candidate || !ctx.includes(candidate)) return;
    const compose = ctx.parsed.compose.get(candidate);
    if (!compose || compose.parseErrors.length) return;
    if (compose.networks) networks = { ...networks, ...compose.networks };
    const text = await ctx.text(candidate);
    if (text === undefined || /(?:^|(?:\s|:|\[|,))!(?:[\w!]|<)/mu.test(text)) return;
    const original = record(ctx.parsed.yaml.get(candidate));
    if (Object.hasOwn(original, "include")) return;
    for (const [name, raw] of Object.entries(compose.services)) {
      const current = record(raw);
      const previous = services.get(name);
      if (Object.hasOwn(current, "extends")) return;
      if (index && previous) {
        const updated = { ...previous, ...current };
        for (const field of ["ports", "volumes"] as const) {
          if (!Object.hasOwn(previous, field) || !Object.hasOwn(current, field)) continue;
          const left = keys(previous[field], field);
          const right = keys(current[field], field);
          if (!left || !right) return;
          updated[field] = [...new Map([...left, ...right]).values()];
        }
        if (Object.hasOwn(previous, "networks") && Object.hasOwn(current, "networks")) {
          const merged = mergeNetworks(previous["networks"], current["networks"]);
          if (!merged) return;
          updated["networks"] = merged;
        }
        if (Object.hasOwn(previous, "env_file") && Object.hasOwn(current, "env_file"))
          updated["env_file"] = [previous["env_file"], current["env_file"]].flat();
        if (Object.hasOwn(current, "environment"))
          updated["environment"] = {
            ...environmentMap(previous["environment"]),
            ...environmentMap(current["environment"]),
          };
        if (typeof previous["build"] === "object" && typeof current["build"] === "object") {
          const before = record(previous["build"]);
          const after = record(current["build"]);
          updated["build"] = {
            ...before,
            ...after,
            args: { ...record(before["args"]), ...record(after["args"]) },
          };
        } else if (typeof previous["build"] === "string" && typeof current["build"] === "object") {
          updated["build"] = { context: previous["build"], ...record(current["build"]) };
        }
        services.set(name, updated);
      } else services.set(name, current);
    }
  }
  // Relative paths belong to the first selected Compose file.
  if (posix.isAbsolute(file)) return;
  return new Map([
    [
      file,
      {
        services: Object.fromEntries(
          [...services].filter(
            ([, service]) =>
              serviceActivation(service, ctx.composeSelection?.profiles) !== "inactive",
          ),
        ),
        parseErrors: [],
        ...(networks ? { networks } : {}),
      },
    ],
  ]);
}

function environmentMap(value: unknown) {
  return Array.isArray(value)
    ? Object.fromEntries(
        value.flatMap<[string, string | null]>((item: unknown) => {
          if (typeof item !== "string") return [];
          const equals = item.indexOf("=");
          return equals < 0 ? [[item, null]] : [[item.slice(0, equals), item.slice(equals + 1)]];
        }),
      )
    : record(value);
}
