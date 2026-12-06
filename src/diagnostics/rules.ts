import { posix } from "node:path";
import { configDirectory, literalPath, record, type DiagnosticContext } from "./context.js";
import type { DiagnosticRuleInfo, DeploymentFinding, DiagnosticSourceResolution } from "./types.js";
import { expandedRules } from "./expansion.js";
import { linkedRules } from "./linked.js";
import { deploymentRules } from "./deployment.js";
import { sourceRule, relativeImportRule } from "./source.js";
import { pythonCiRule } from "./python.js";
import { scriptInvocation } from "./resolution.js";

export interface Observation {
  file: string;
  detail: string;
  key?: string;
  line?: number | undefined;
  service?: string;
  potential?: boolean;
  containsKeyMaterial?: boolean;
  expected?: string;
  applicationFile?: string;
  evidence?: Array<{ file: string; detail: string }>;
  correlation?: { key: string; reason: string };
}

export interface DiagnosticRule extends DiagnosticRuleInfo {
  applies?: (context: DiagnosticContext) => boolean;
  unavailableReason?: string;
  unavailableCode?: "missing-evidence" | "read-limit";
  impact: string;
  recommendation: string;
  verification?: string;
  evaluate(context: DiagnosticContext): Promise<RuleEvaluation> | RuleEvaluation;
}

type RuleEvaluation =
  | Observation[]
  | {
      sourceResolution?: DiagnosticSourceResolution;
      observations: Observation[];
      incomplete?: true;
      reason?: string;
      reasonCode?: "unsupported-syntax" | "missing-evidence" | "read-limit";
    }
  | undefined;

const manifests = (context: DiagnosticContext) =>
  [...context.entries.keys()].filter((file) => posix.basename(file) === "package.json");

function define(
  id: string,
  category: DiagnosticRuleInfo["category"],
  title: string,
  technologies: string[],
  impact: string,
  recommendation: string,
  evaluate: DiagnosticRule["evaluate"],
  severity: DeploymentFinding["severity"] = "error",
): DiagnosticRule {
  return {
    id,
    title,
    description: title,
    category,
    technologies,
    impact,
    recommendation,
    evaluate,
    severity,
    ...(id === "ENV-001"
      ? {
          unavailableCode: "missing-evidence" as const,
          unavailableReason:
            "Readable declaration evidence is incomplete for one or more application references.",
        }
      : {}),
    ...(id === "SEC-002"
      ? {
          unavailableCode: "read-limit" as const,
          unavailableReason:
            "Some source files exceeded the supplemental read limits or were inaccessible.",
        }
      : {}),
  };
}

const source = /\.(?:[cm]?[jt]sx?|py)$/u;
const secretName =
  /(?:PASSWORD|PRIVATE_KEY|CLIENT_SECRET|ACCESS_TOKEN|SECRET_KEY|API_KEY)(?:_|$)/iu;
const composeFiles = (context: DiagnosticContext) => [...context.parsed.compose.entries()];
const services = (context: DiagnosticContext) =>
  composeFiles(context).flatMap(([file, compose]) =>
    Object.entries(record(compose.services)).map(([service, value]) => ({
      file,
      service,
      value: record(value),
      compose,
    })),
  );

export function applies(rule: DiagnosticRule, ctx: DiagnosticContext): boolean {
  if (rule.applies) return rule.applies(ctx);
  switch (rule.category) {
    case "configuration":
    case "dependencies":
    case "runtime":
      return manifests(ctx).length > 0;
    case "environment":
      return ctx.intelligence.environment.referencedVariables.some(({ referencedIn }) =>
        referencedIn.some(({ relativePath }) => ctx.includes(relativePath)),
      );
    case "docker":
    case "network":
    case "database":
      return (
        ctx.parsed.compose.size > 0 ||
        [...ctx.entries.keys()].some((file) =>
          /(?:^|\/)(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/u.test(file),
        )
      );
    case "proxy":
      return [...ctx.entries.keys()].some((file) =>
        /(?:^|\/)(?:nginx[^/]*\.conf|Caddyfile)$/iu.test(file),
      );
    case "build":
      return [...ctx.parsed.json.keys()].some((file) =>
        /^tsconfig(?:\.[\w-]+)?\.json$/u.test(posix.basename(file)),
      );
    case "deployment":
      return [...ctx.entries.keys()].some((file) =>
        /^(?:vercel\.json|railway\.json|netlify\.toml|render\.ya?ml)$/u.test(posix.basename(file)),
      );
    case "cicd":
      return [...ctx.entries.keys()].some((file) =>
        /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file),
      );
    default:
      return true;
  }
}

export const builtinRules: readonly DiagnosticRule[] = [
  ...expandedRules,
  ...linkedRules,
  ...deploymentRules,
  sourceRule,
  relativeImportRule,
  pythonCiRule,
  define(
    "APP-001",
    "configuration",
    "Invalid npm manifest structure",
    ["Node.js"],
    "Package tooling may reject the manifest.",
    "Use a JSON object with object-valued scripts and dependency sections.",
    (ctx) =>
      manifests(ctx)
        .filter((file) => ctx.parsed.json.has(file))
        .flatMap((file) => {
          const value = ctx.parsed.json.get(file);
          const manifest = record(value);
          return !value ||
            typeof value !== "object" ||
            Array.isArray(value) ||
            [
              "scripts",
              "dependencies",
              "devDependencies",
              "peerDependencies",
              "optionalDependencies",
            ].some(
              (key) =>
                Object.hasOwn(manifest, key) &&
                (!manifest[key] ||
                  typeof manifest[key] !== "object" ||
                  Array.isArray(manifest[key])),
            )
            ? [{ file, detail: "The parsed manifest has an invalid top-level or section type." }]
            : [];
        }),
  ),
  define(
    "DEP-001",
    "dependencies",
    "Multiple package-manager lockfiles in one directory",
    ["npm", "pnpm", "Yarn", "Bun"],
    "Deployments may select different dependency resolutions.",
    "Keep the lockfile for the intended package manager and configure deployment explicitly.",
    (ctx) => {
      const locks = new Set([
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
      ]);
      return manifests(ctx).flatMap((file) => {
        const root = posix.dirname(file);
        const matches = [...locks].filter((lock) => ctx.entries.has(posix.join(root, lock)));
        return matches.length > 1
          ? [
              {
                file: posix.join(root, matches[0]!),
                detail: "Multiple supported lockfiles share the same manifest directory.",
                potential: true,
              },
            ]
          : [];
      });
    },
    "warning",
  ),
  define(
    "DEP-002",
    "dependencies",
    "Invalid dependency declaration",
    ["Node.js"],
    "The package manager may reject dependency resolution.",
    "Use a nonempty string for each dependency requirement.",
    (ctx) =>
      manifests(ctx).flatMap((file) => {
        const manifest = record(ctx.parsed.json.get(file));
        return [
          "dependencies",
          "devDependencies",
          "peerDependencies",
          "optionalDependencies",
        ].flatMap((key) =>
          Object.values(record(manifest[key])).some(
            (value) => typeof value !== "string" || !value.trim(),
          )
            ? [
                {
                  file,
                  key,
                  detail: key + " contains a non-string or empty dependency specification.",
                },
              ]
            : [],
        );
      }),
  ),
  define(
    "RUN-001",
    "runtime",
    "Conflicting exact Node.js version pins",
    ["Node.js"],
    "Different tools may select incompatible Node.js runtimes.",
    "Align exact version pins in the npm engines field and local version files.",
    async (ctx) => {
      const observations: Observation[] = [];
      for (const file of manifests(ctx)) {
        const engine = record(record(ctx.parsed.json.get(file))["engines"])["node"];
        if (typeof engine !== "string" || !/^v?\d+\.\d+\.\d+$/u.test(engine)) continue;
        for (const versionFile of [".nvmrc", ".node-version"]) {
          const candidate = posix.join(posix.dirname(file), versionFile);
          const value = (await ctx.text(candidate))?.trim();
          if (
            value &&
            /^v?\d+\.\d+\.\d+$/u.test(value) &&
            value.replace(/^v/, "") !== engine.replace(/^v/, "")
          ) {
            observations.push({
              file: candidate,
              detail:
                "The exact local runtime pin differs from the manifest's exact engines.node pin.",
            });
          }
        }
      }
      return observations;
    },
  ),
  define(
    "BUILD-001",
    "build",
    "Missing literal TypeScript configuration reference",
    ["TypeScript"],
    "TypeScript project-reference builds may fail.",
    "Correct the reference to a TypeScript configuration file or project directory.",
    async (ctx) => {
      const findings: Observation[] = [];
      for (const [file, value] of ctx.parsed.json) {
        if (!/^tsconfig(?:\.[\w-]+)?\.json$/u.test(posix.basename(file))) continue;
        const references = record(value)["references"];
        if (!Array.isArray(references)) continue;
        for (const [index, entry] of references.entries()) {
          const path = literalPath(posix.dirname(file), record(entry)["path"]);
          if (path && (await ctx.missing(path)))
            findings.push({
              file,
              key: String(index),
              detail: "A literal TypeScript project reference points to a missing local path.",
            });
        }
      }
      return findings;
    },
  ),
  define(
    "ENV-001",
    "environment",
    "Reference absent from inspected environment declarations",
    ["JavaScript", "TypeScript", "Python"],
    "A deployment that depends on inspected declarations alone may lack configuration.",
    "Verify variable provisioning in the deployment environment or secret manager.",
    async (ctx) => {
      const { environment } = ctx.intelligence;
      const byOwner = new Map<string | undefined, Set<string>>();
      const namesFor = (file: string) => {
        const owner = ctx.owner(file);
        const names = byOwner.get(owner) ?? new Set<string>();
        byOwner.set(owner, names);
        return names;
      };
      for (const { file, name } of environment.declaredVariables) {
        if (ctx.includes(file)) {
          namesFor(file).add(name);
          ctx.recordParsed(file);
        } else ctx.excludeRead(file);
      }
      let incomplete = false;
      for (const file of ctx.entries.keys()) {
        if (!/^\.env\.(?:example|template|sample)$/u.test(posix.basename(file))) continue;
        if (!ctx.includes(file)) {
          ctx.excludeRead(file);
          continue;
        }
        if (ctx.scan.parsedFiles.env.has(file)) {
          ctx.recordParsed(file);
          continue;
        }
        const text = await ctx.text(file);
        if (text === undefined) {
          incomplete = true;
          continue;
        }
        const names = namesFor(file);
        for (const match of text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w]*)[ \t]*=/gmu)) {
          if (match[1]) names.add(match[1]);
        }
      }
      const observations = environment.referencedVariables.flatMap(({ name, referencedIn }) => {
        const evaluated = new Set<string | undefined>();
        return referencedIn.flatMap((location) => {
          if (!ctx.includes(location.relativePath)) return [];
          const owner = ctx.owner(location.relativePath);
          if (evaluated.has(owner)) return [];
          evaluated.add(owner);
          const names = byOwner.get(owner);
          if (!names?.size) {
            const component = ctx.relationships.component(
              "source",
              location.relativePath,
              name,
              owner,
            );
            if (component)
              ctx.relationships.relate(
                "environment-provisioning",
                component,
                undefined,
                "incomplete",
                "unreadable-evidence",
                "environment",
              );
            incomplete = true;
            return [];
          }
          if (names.has(name)) return [];
          return [
            {
              file: location.relativePath,
              line: location.line,
              key: name,
              potential: true,
              detail:
                "A referenced variable is absent from the inspected declarations for its application. Runtime availability is unknown.",
            },
          ];
        });
      });
      return incomplete ? { observations, incomplete } : observations;
    },
    "warning",
  ),
  define(
    "SEC-001",
    "security",
    "Sensitive-looking public-prefixed environment name",
    ["Next.js", "Vite", "React"],
    "The variable may be embedded in a client bundle by frontend tooling.",
    "Verify the variable is intentionally public. Keep credentials in server-only configuration.",
    (ctx) =>
      ctx.intelligence.environment.referencedVariables.flatMap(
        ({ name, isPublic, referencedIn }) => {
          const location =
            referencedIn.find(({ relativePath }) => ctx.includes(relativePath)) ?? referencedIn[0];
          return isPublic && secretName.test(name) && location
            ? [
                {
                  file: location.relativePath,
                  line: location.line,
                  key: name,
                  detail:
                    "A public-prefixed variable name suggests credentials. The value was not inspected.",
                  potential: true,
                },
              ]
            : [];
        },
      ),
    "warning",
  ),
  define(
    "SEC-002",
    "security",
    "Private key marker in inspected source",
    ["JavaScript", "TypeScript", "Python"],
    "Private key material in project source may be included in deployment artifacts.",
    "Verify the marker. Move real key material to a secret manager and rotate it if exposed.",
    async (ctx) => {
      const findings: Observation[] = [];
      const targets = [...ctx.entries.values()].filter(
        (entry) => !entry.isDirectory && source.test(entry.relativePath),
      );
      targets.sort(
        (left, right) =>
          Number(ctx.includes(right.relativePath)) - Number(ctx.includes(left.relativePath)),
      );
      let unavailable = false;
      for (const { relativePath: file } of targets) {
        const text = await ctx.text(file);
        if (text === undefined) {
          unavailable = true;
          continue;
        }
        const match =
          /^\s*(?:["'`])?-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----\s*$/mu.exec(
            text,
          );
        if (match)
          findings.push({
            file,
            line: text.slice(0, match.index).split("\n").length,
            detail: "Private key header marker detected. Content withheld.",
            containsKeyMaterial:
              /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\r?\n(?:[A-Za-z0-9+/=]{32,}\r?\n)+-----END (?:[A-Z]+ )?PRIVATE KEY-----/u.test(
                text,
              ),
            potential: true,
          });
      }
      return unavailable ? { observations: findings, incomplete: true } : findings;
    },
    "warning",
  ),
  define(
    "DOCK-001",
    "docker",
    "Missing literal Compose build context",
    ["Docker Compose"],
    "The service image may fail to build.",
    "Correct the local build context relative to the Compose file.",
    async (ctx) => {
      const findings: Observation[] = [];
      for (const { file, service, value } of services(ctx)) {
        const build = value["build"];
        const target = literalPath(
          configDirectory(file),
          typeof build === "string" ? build : record(build)["context"],
        );
        if (target && (await ctx.missing(target)))
          findings.push({ file, service, detail: "The declared local build context is missing." });
      }
      return findings;
    },
  ),
  define(
    "DOCK-002",
    "docker",
    "Compose dependency not declared in the inspected file",
    ["Docker Compose"],
    "Service startup ordering may be invalid when this file runs by itself.",
    "Check the service name and the effective set of Compose files used for deployment.",
    (ctx) =>
      services(ctx).flatMap(({ file, service, value, compose }) => {
        const refs = value["depends_on"];
        const dependencies: unknown[] = Array.isArray(refs) ? refs : Object.keys(record(refs));
        return dependencies.flatMap((ref, index) =>
          typeof ref === "string" && /^[\w.-]+$/u.test(ref) && !Object.hasOwn(compose.services, ref)
            ? [
                {
                  file,
                  service,
                  key: String(index),
                  detail:
                    "A depends_on service does not appear in this file. Other Compose files may supply it.",
                  potential: true,
                },
              ]
            : [],
        );
      }),
    "warning",
  ),
  define(
    "NET-001",
    "network",
    "Invalid literal Compose port",
    ["Docker Compose"],
    "A container port mapping may be rejected.",
    "Use a target port in 1–65535 and a published port in the supported range.",
    (ctx) =>
      services(ctx).flatMap(({ file, service, value }) => {
        const ports = value["ports"];
        if (!Array.isArray(ports)) return [];
        return ports.flatMap((port: unknown, index) => {
          const item = record(port);
          const match =
            typeof port === "string" ? /^(?:(\d+):)?(\d+)(?:\/(?:tcp|udp))?$/u.exec(port) : null;
          const target = match
            ? Number(match[2])
            : typeof port === "number"
              ? port
              : item["target"];
          const host = match?.[1] === undefined ? item["published"] : Number(match[1]);
          const invalid = (n: unknown, min: number) => {
            const number = typeof n === "string" && /^\d+$/u.test(n) ? Number(n) : n;
            return (
              typeof number === "number" &&
              (!Number.isInteger(number) || number < min || number > 65535)
            );
          };
          return invalid(target, 1) || invalid(host, 0)
            ? [
                {
                  file,
                  service,
                  key: String(index),
                  detail: "A literal Compose port number is outside its supported range.",
                },
              ]
            : [];
        });
      }),
  ),
  define(
    "DB-001",
    "database",
    "Database Compose health check references an invalid port",
    ["PostgreSQL", "MySQL", "MongoDB", "Redis"],
    "The database service may never become healthy.",
    "Correct the literal port in the database readiness command.",
    (ctx) =>
      services(ctx).flatMap(({ file, service, value }) => {
        const image = value["image"];
        if (
          typeof image !== "string" ||
          !/^(?:postgres|mysql|mariadb|mongo|redis|valkey)(?=[:@]|$)/u.test(image)
        )
          return [];
        const test = record(value["healthcheck"])["test"];
        const command =
          Array.isArray(test) && test.every((part) => typeof part === "string")
            ? test.join(" ")
            : test;
        if (typeof command !== "string") return [];
        const invocation =
          /^(?:(?:CMD|CMD-SHELL) )?(pg_isready|redis-cli|mysqladmin|mongosh) ([\w =.-]+)$/u.exec(
            command,
          );
        if (!invocation) return [];
        const shortPortFlag =
          invocation[1] === "mysqladmin" ? "-P " : invocation[1] === "mongosh" ? "" : "-p ";
        const port =
          /(?:^| )--port[ =](\d+)(?= |$)/u.exec(invocation[2] ?? "")?.[1] ??
          (shortPortFlag
            ? new RegExp("(?:^| )" + shortPortFlag + "(\\d+)(?= |$)", "u").exec(
                invocation[2] ?? "",
              )?.[1]
            : undefined);
        return port && (Number(port) < 1 || Number(port) > 65535)
          ? [
              {
                file,
                service,
                detail:
                  "A recognized database readiness command specifies an invalid literal port.",
              },
            ]
          : [];
      }),
  ),
  define(
    "PROXY-001",
    "proxy",
    "Invalid literal reverse proxy target port",
    ["Nginx", "Caddy"],
    "The proxy may reject its configuration.",
    "Set the upstream to a supported literal port or verify the intended template expansion.",
    async (ctx) => {
      const findings: Observation[] = [];
      for (const file of ctx.entries.keys()) {
        if (!/(?:^|\/)(?:nginx[^/]*\.conf|Caddyfile)$/iu.test(file)) continue;
        const text = await ctx.text(file);
        if (text === undefined) continue;
        for (const [index, line] of text.split("\n").entries()) {
          const port =
            /^\s*(?:proxy_pass|reverse_proxy)\s+(?:https?:\/\/)?[\w.-]+:(\d+)(?=[/;\s]|$)/u.exec(
              line,
            )?.[1];
          if (port && (Number(port) < 1 || Number(port) > 65535))
            findings.push({
              file,
              line: index + 1,
              detail: "The literal reverse proxy target port is outside 1–65535.",
            });
        }
      }
      return findings;
    },
  ),
  define(
    "DEPLOY-001",
    "deployment",
    "Deployment command references a missing npm script",
    ["Vercel", "Railway", "Netlify", "Render"],
    "The configured deployment command may fail before starting the application.",
    "Correct the deployment command or define the intended script in the matching package manifest.",
    (ctx) => {
      const targets = [
        ...[...ctx.parsed.json].filter(([file]) => /(?:^|\/)(vercel|railway)\.json$/u.test(file)),
        ...[...ctx.parsed.toml].filter(([file]) => posix.basename(file) === "netlify.toml"),
        ...[...ctx.parsed.yaml].filter(([file]) => /^render\.ya?ml$/u.test(posix.basename(file))),
      ];
      return targets.flatMap(([file, content]) => {
        const config = record(content);
        const renderServices = config["services"];
        const units = Array.isArray(renderServices) ? renderServices.map(record) : [config];
        return units.flatMap((unit, index) => {
          const build = record(unit["build"]);
          const root = literalPath(posix.dirname(file), unit["rootDir"] ?? build["base"] ?? ".");
          if (!root) return [];
          const candidate = posix.join(root, "package.json");
          return [
            unit["buildCommand"] ?? build["buildCommand"] ?? build["command"],
            unit["startCommand"] ?? record(unit["deploy"])["startCommand"],
          ].flatMap((command, slot) => {
            const invocation = scriptInvocation(
              ctx,
              "deployment-command",
              file,
              index + ":" + slot,
              candidate,
              command,
            );
            const link = invocation?.link;
            if (!invocation || !link?.target || link.reason !== "missing-target") return [];
            const manifestFile = link.target.file;
            return [
              {
                file,
                key: index + ":" + slot,
                applicationFile: manifestFile,
                evidence: [
                  {
                    file: manifestFile,
                    detail: "The matching manifest does not declare this script.",
                  },
                ],
                correlation: {
                  key: JSON.stringify([manifestFile, invocation.script]),
                  reason: "Commands name the same missing script in the same package manifest.",
                },
                detail:
                  "A literal npm command references a script absent from the matching manifest.",
                potential: true,
              },
            ];
          });
        });
      });
    },
    "warning",
  ),
  define(
    "CI-001",
    "cicd",
    "GitHub Actions command references a missing npm script",
    ["GitHub Actions"],
    "The workflow step may fail when executed.",
    "Correct the workflow command or define its script in the step's working directory.",
    (ctx) =>
      [...ctx.parsed.yaml].flatMap(([file, content]) => {
        if (!/^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file)) return [];
        const workflow = record(content);
        return Object.values(record(workflow["jobs"])).flatMap((job, jobIndex) => {
          const data = record(job);
          const steps = data["steps"];
          if (!Array.isArray(steps)) return [];
          return steps.flatMap((entry: unknown, index) => {
            const step = record(entry);
            const root = literalPath(
              ".",
              step["working-directory"] ??
                record(record(data["defaults"])["run"])["working-directory"] ??
                record(record(workflow["defaults"])["run"])["working-directory"] ??
                ".",
            );
            if (!root) return [];
            const invocation = scriptInvocation(
              ctx,
              "ci-command",
              file,
              jobIndex + ":" + index,
              posix.join(root, "package.json"),
              step["run"],
            );
            const link = invocation?.link;
            if (!invocation || !link?.target || link.reason !== "missing-target") return [];
            const manifestFile = link.target.file;
            return [
              {
                file,
                applicationFile: manifestFile,
                key: jobIndex + ":" + index,
                detail: "A literal workflow npm command references a missing manifest script.",
                potential: true,
                evidence: [
                  {
                    file: manifestFile,
                    detail: "The matching manifest does not declare this script.",
                  },
                ],
                correlation: {
                  key: JSON.stringify([manifestFile, invocation.script]),
                  reason: "Commands name the same missing script in the same package manifest.",
                },
              },
            ];
          });
        });
      }),
    "warning",
  ),
];
