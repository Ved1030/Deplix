import type { DiagnosticContext } from "./context.js";
import { record } from "./context.js";
import type { Component, Relationship } from "./relationships.js";

export function scriptInvocation(
  ctx: DiagnosticContext,
  kind: "deployment-command" | "ci-command",
  file: string,
  slot: string,
  manifestFile: string,
  command: unknown,
) {
  if (typeof command !== "string" || command.length > 1024) return;
  const match = /^npm (?:run(?:-script)? ([\w:-]+)|(test))(?:\s+--\s+[\w -]+)?$/u.exec(
    command.trim(),
  );
  const script = match?.[1] ?? match?.[2];
  if (!script) return;
  const graph = ctx.relationships;
  const owner = ctx.owner(manifestFile);
  const source = graph.component(kind, file, slot, owner);
  const exists = ctx.parsed.json.has(manifestFile);
  const declared =
    exists && Object.hasOwn(record(record(ctx.parsed.json.get(manifestFile))["scripts"]), script);
  const target = graph.component(
    declared ? "script" : "manifest",
    manifestFile,
    declared ? script : "",
    owner,
  );
  if (!source || !target) return;
  const link = graph.relate(
    "invokes-script",
    source,
    target,
    !exists ? "incomplete" : declared ? "resolved" : "unresolved",
    !exists ? "unreadable-evidence" : declared ? "observed" : "missing-target",
    "command",
  );
  return { link, script };
}

export function stageSelection(
  ctx: DiagnosticContext,
  file: string,
  service: string,
  dockerfile: string,
  requested: string,
): Relationship | undefined {
  const graph = ctx.relationships;
  const owner = ctx.owner(dockerfile);
  const source = graph.component("compose-service", file, service, owner);
  const target = graph.component("dockerfile", dockerfile, "", owner);
  if (!source || !target) return;
  const parsed = ctx.parsed.dockerfile.get(dockerfile);
  if (!parsed || parsed.parseErrors.length)
    return graph.relate(
      "build-target",
      source,
      target,
      "incomplete",
      "unreadable-evidence",
      "build.target",
    );
  const observed = parsed.instructions
    .filter(({ instruction }) => instruction === "FROM")
    .map(({ value }) => /^[\w./:@-]+(?:\s+as\s+([\w.-]+))?$/iu.exec(value));
  if (!observed.length || observed.some((stage) => !stage))
    return graph.relate(
      "build-target",
      source,
      target,
      "unsupported",
      "unsupported-syntax",
      "build.target",
    );
  const candidates: Component[] = [];
  for (const [slot, stage] of observed.entries()) {
    if (stage?.[1]?.toLowerCase() === requested.toLowerCase()) {
      const candidate = graph.component("docker-stage", dockerfile, String(slot), owner);
      if (!candidate) return;
      candidates.push(candidate);
    }
  }
  if (candidates.length === 1)
    return graph.relate(
      "build-target",
      source,
      candidates[0],
      "resolved",
      "observed",
      "build.target",
    );
  return graph.relate(
    "build-target",
    source,
    target,
    candidates.length ? "ambiguous" : "unresolved",
    candidates.length ? "multiple-candidates" : "missing-target",
    "build.target",
    candidates,
  );
}
