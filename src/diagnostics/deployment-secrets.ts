import { posix } from "node:path";
import { isSensitiveFieldName } from "../security/secrets.js";
import { literalCredential } from "../security/credential-evidence.js";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { environmentMapping } from "./environment.js";
import { securityServices } from "./infrastructure-security.js";
import type { Observation } from "./rules.js";

export function deploymentSecrets(ctx: DiagnosticContext) {
  const findings: Observation[] = [];
  for (const [file, docker] of ctx.parsed.dockerfile) {
    ctx.scan.cancellationToken.throwIfCancelled();
    if (!ctx.includes(file) || docker.parseErrors.length) continue;
    const globalArgs = new Set<string>();
    let args = globalArgs;
    const stages = new Map<string, { args: Set<string>; copyLine: number | undefined }>();
    const endings = new Map(
      docker.stages.flatMap((stage) => {
        const end = stage.instructions.at(-1);
        return stage.name && end ? [[end.line, stage.name] as const] : [];
      }),
    );
    let copyLine: number | undefined;
    for (const { instruction, value, line } of docker.instructions) {
      ctx.scan.cancellationToken.throwIfCancelled();
      if (instruction === "FROM") {
        const parent = stages.get(value.split(/\s+/u)[0]!.toLowerCase());
        args = new Set(parent?.args);
        copyLine = parent?.copyLine;
      }
      if (instruction === "ARG" || instruction === "ENV") {
        if (instruction === "ARG" && /^[A-Za-z_]\w*$/u.test(value) && globalArgs.has(value))
          args.add(value);
        const entries = [...value.matchAll(/(?:^|\s)([A-Za-z_]\w*)=("[^"]*"|'[^']*'|[^\s]+)/gu)];
        const legacy =
          instruction === "ENV" && !entries.length
            ? /^([A-Za-z_]\w*)\s+(.*)$/u.exec(value)
            : undefined;
        if (legacy) entries.push(legacy);
        for (const [, name, scalar] of entries) {
          if (!name || !scalar) continue;
          const secret = literalCredential(name, scalar);
          if (instruction === "ARG" && !secret) args.delete(name);
          if (secret) {
            if (instruction === "ARG") args.add(name);
            findings.push({
              file,
              line,
              key: "docker-credential",
              potential: true,
              detail:
                "A Docker build instruction contains a credential-shaped literal. The value is withheld.",
            });
          } else if (instruction === "ENV" && isSensitiveFieldName(name)) {
            const ref = /^\$\{?([A-Za-z_]\w*)\}?$/u.exec(scalar)?.[1];
            if (ref && args.has(ref))
              findings.push({
                file,
                line,
                key: "docker-retention",
                potential: true,
                detail:
                  "An image environment instruction retains a sensitive build argument. Its value is withheld.",
              });
          }
        }
      }
      if (instruction === "COPY" || instruction === "ADD") {
        if (
          /^(?!-).*\S\s+\S+$/u.test(value) &&
          value
            .trim()
            .split(/\s+/u)
            .slice(0, -1)
            .some((path) =>
              /(?:^|\/)(?:\.env\.(?:local|production)|id_(?:rsa|ed25519)|[^/]+\.key)$/u.test(path),
            )
        ) {
          copyLine = line;
        }
      }
      const stage = endings.get(line);
      if (stage) stages.set(stage.toLowerCase(), { args: new Set(args), copyLine });
    }
    if (copyLine !== undefined)
      findings.push({
        file,
        line: copyLine,
        key: "final-secret-copy",
        potential: true,
        detail: "The final image stage retains an explicitly copied secret-bearing file path.",
      });
  }
  for (const { file, service, config, activation } of securityServices(ctx)) {
    ctx.scan.cancellationToken.throwIfCancelled();
    if (activation !== "active") continue;
    if (
      environmentMapping(config["environment"]).some(([name, value]) =>
        literalCredential(name, value),
      )
    )
      findings.push({
        file,
        service,
        key: "compose-credential",
        potential: true,
        detail:
          "The effective service environment embeds a credential-shaped literal. Its value is withheld.",
      });
    if (
      environmentMapping(record(config["build"])["args"]).some(([name, value]) =>
        literalCredential(name, value),
      )
    )
      findings.push({
        file,
        service,
        key: "compose-build-credential",
        potential: true,
        detail:
          "The effective service build arguments embed a credential-shaped literal. Its value is withheld.",
      });
  }
  return findings;
}

export function securityStartupFiles(ctx: DiagnosticContext) {
  const files = new Set<string>();
  for (const [file, raw] of ctx.parsed.json) {
    if (posix.basename(file) !== "package.json" || !ctx.includes(file)) continue;
    const script = record(record(raw)["scripts"])["start"];
    const entry = typeof script === "string" ? /^node\s+([\w./-]+)$/u.exec(script)?.[1] : undefined;
    const path = literalPath(posix.dirname(file), entry);
    if (path && ctx.owner(path) === ctx.owner(file)) files.add(path);
  }
  return files;
}
