import { posix } from "node:path";
import { parseEnvironmentText } from "../scanner/parsers/index.js";
import type { EnvFileResult } from "../scanner/types/index.js";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import {
  javascriptEnvironment,
  pythonEnvironment,
  variableName,
  type EnvironmentReference,
} from "./environment-source.js";
import type { DiagnosticRule, Observation } from "./rules.js";
import { sourceResolver, sourceSyntax } from "./source.js";
import type { DiagnosticEnvironmentResolution } from "./types.js";

const sourcePattern = /\.(?:[cm]?[jt]sx?|py)$/u;
const envName = /^\.env(?:\.[\w.-]+)?$/u;
const exampleFile = /^\.env\.(?:example|template|sample)$/u;
const publicName = /^(?:NEXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_)/u;
const secretName =
  /(?:PASSWORD|PRIVATE_KEY|CLIENT_SECRET|ACCESS_TOKEN|SECRET_KEY|API_KEY|API_TOKEN)(?:_|$)/iu;
const productionOrder = [".env.production.local", ".env.local", ".env.production", ".env"];
const viteBuiltins = new Set(["BASE_URL", "MODE", "DEV", "PROD", "SSR"]);

export type EnvironmentState =
  | "declared"
  | "supplied"
  | "requiredMissing"
  | "optional"
  | "defaulted"
  | "external"
  | "ambiguous"
  | "unsupported"
  | "incomplete";

type Channel = "dotenv" | "example" | "build" | "image" | "file" | "mapping" | "ci" | "hosting";
interface Provision {
  file: string;
  channel: Channel;
  state: "declared" | "supplied" | "defaulted" | "external";
  empty?: true;
}
interface ServiceEnvironment {
  file: string;
  name: string;
  entry?: string;
  dockerfile?: string;
  exactStartup: boolean;
  variables: Map<string, Provision>;
  mappedNames: Set<string>;
  unknown: boolean;
}
interface LocatedReference extends EnvironmentReference {
  file: string;
}

export function serviceEnvironmentFiles(file: string, raw: unknown) {
  if (raw === undefined) return [];
  return (Array.isArray(raw) ? raw : [raw]).map((value, index) => {
    const item = record(value);
    const path = literalPath(posix.dirname(file), typeof value === "string" ? value : item["path"]);
    return {
      index,
      path,
      raw: item["format"] === "raw",
      required: item["required"] === undefined || item["required"] === true,
      unknown:
        !path ||
        (item["required"] !== undefined && typeof item["required"] !== "boolean") ||
        (item["format"] !== undefined && item["format"] !== "raw"),
    };
  });
}

export function environmentMapping(raw: unknown): Array<[string, unknown]> {
  if (!Array.isArray(raw))
    return Object.entries(record(raw)).filter(([name]) => variableName.test(name));
  return raw.flatMap((value) => {
    if (typeof value !== "string") return [];
    const equals = value.indexOf("=");
    const name = equals < 0 ? value : value.slice(0, equals);
    return variableName.test(name)
      ? [[name, equals < 0 ? undefined : value.slice(equals + 1)]]
      : [];
  });
}

function interpolation(value: unknown) {
  if (typeof value !== "string") return [];
  return [...value.matchAll(/(?<!\$)\$\{([A-Za-z_]\w*)(?:(:?[-+?])([^}]*))?\}/gu)].map((match) => ({
    name: match[1]!,
    use: (/^-|^:-/u.test(match[2] ?? "")
      ? "defaulted"
      : /\?/u.test(match[2] ?? "")
        ? "required"
        : "ordinary") as EnvironmentReference["use"],
  }));
}

const contexts = new WeakMap<DiagnosticContext, EnvironmentResolver>();

export function environmentResolver(ctx: DiagnosticContext) {
  const existing = contexts.get(ctx);
  if (existing) return existing;
  const model = new EnvironmentResolver(ctx);
  contexts.set(ctx, model);
  return model;
}

class EnvironmentResolver {
  readonly files = new Map<string, Promise<EnvFileResult | undefined>>();
  readonly sources = new Map<string, EnvironmentReference[]>();
  readonly exposureFiles = new Set<string>();
  readonly declarations = new Map<string, Map<string, Provision[]>>();
  readonly deployment = new Map<string, Map<string, Provision>>();
  readonly services: ServiceEnvironment[] = [];
  private readonly images = new Map<
    string,
    { variables: Map<string, Provision>; unknown: boolean }
  >();
  private readonly servicesByEntry = new Map<string, ServiceEnvironment[]>();
  private readonly frameworks = new Map<string, "next" | "vite" | undefined>();
  readonly interpolation: LocatedReference[] = [];
  readonly statistics: DiagnosticEnvironmentResolution = {
    references: 0,
    required: 0,
    declarations: 0,
    relationships: 0,
    declared: 0,
    supplied: 0,
    requiredMissing: 0,
    optional: 0,
    defaulted: 0,
    external: 0,
    ambiguous: 0,
    unsupported: 0,
    incomplete: 0,
  };

  constructor(private readonly ctx: DiagnosticContext) {}

  readFile(file: string) {
    const cached = this.files.get(file);
    if (cached) return cached;
    const parsed = this.ctx.parsed.env.get(file);
    if (parsed) this.ctx.recordParsed(file);
    const result = parsed
      ? Promise.resolve(parsed)
      : this.ctx
          .text(file)
          .then((text) => (text === undefined ? undefined : parseEnvironmentText(text)));
    this.files.set(file, result);
    return result;
  }

  async readSource(file: string) {
    const text = await this.ctx.text(file);
    if (text === undefined) return;
    const previous = this.sources.get(file);
    if (previous) return previous;
    const current = await this.parseSource(file, text);
    if (current) {
      this.sources.set(file, current);
      if (
        current.some(
          ({ name, channel, credentialLiteral }) =>
            credentialLiteral ||
            (name &&
              secretName.test(name) &&
              (channel === "client-build" || publicName.test(name))),
        )
      )
        this.exposureFiles.add(file);
    }
    return current;
  }

  private async parseSource(file: string, text: string) {
    if (file.endsWith(".py"))
      return /\b(?:environ|getenv)\b/u.test(text) ? pythonEnvironment(text) : [];
    if (!/\benv\b/u.test(text)) return [];
    try {
      const { ts, source } = await sourceSyntax(this.ctx, file, text);
      return javascriptEnvironment(ts, source);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }

  private ownerKey(file: string): string {
    return this.ctx.owner(file) ?? posix.dirname(file);
  }

  private declare(file: string, name: string, channel: Channel, state: Provision["state"]) {
    const owner = this.ownerKey(file);
    const entries = this.declarations.get(owner) ?? new Map<string, Provision[]>();
    this.declarations.set(owner, entries);
    const current = entries.get(name) ?? [];
    current.push({ file, channel, state });
    entries.set(name, current);
    this.statistics.declarations++;
  }

  async inspectDeclarations() {
    for (const [file, entry] of this.ctx.entries) {
      if (entry.isDirectory || !envName.test(posix.basename(file))) continue;
      if (!this.ctx.includes(file)) {
        this.ctx.excludeRead(file);
        continue;
      }
      const parsed = await this.readFile(file);
      if (!parsed || parsed.parseErrors.length) this.statistics.incomplete++;
      for (const { name, hasDefault, interpolated } of parsed?.declarations ?? [])
        this.declare(
          file,
          name,
          exampleFile.test(posix.basename(file)) ? "example" : "dotenv",
          interpolated ? "external" : hasDefault ? "supplied" : "declared",
        );
    }

    for (const [file] of this.ctx.parsed.dockerfile) {
      if (this.ctx.includes(file)) this.inspectImage(file);
    }

    // Workflow values never prove availability to the deployed application.
    for (const [file, value] of this.ctx.parsed.yaml) {
      if (!/^\.github\/workflows\/.+\.ya?ml$/u.test(file) || !this.ctx.includes(file)) continue;
      const workflow = record(value);
      const layers = [workflow];
      for (const raw of Object.values(record(workflow["jobs"]))) {
        const job = record(raw);
        layers.push(job);
        if (Array.isArray(job["steps"])) layers.push(...job["steps"].map(record));
      }
      for (const layer of layers)
        for (const [name, value] of environmentMapping(layer["env"])) {
          this.deploymentProvision(file, name, "ci");
          if (
            typeof value === "string" &&
            /^\s*\$\{\{\s*(?:secrets|vars|env)\.[A-Za-z_]\w*\s*\}\}\s*$/u.test(value)
          ) {
            this.statistics.references++;
            this.statistics.external++;
          }
        }
    }
    for (const [file, value] of this.ctx.parsed.json) {
      if (posix.basename(file) !== "vercel.json" || !this.ctx.includes(file)) continue;
      const config = record(value);
      for (const [name] of environmentMapping(config["env"]))
        this.deploymentProvision(file, name, "hosting");
      for (const [name] of environmentMapping(record(config["build"])["env"]))
        this.deploymentProvision(file, name, "build");
    }
  }

  private deploymentProvision(file: string, name: string, channel: Channel) {
    this.statistics.declarations++;
    if (channel === "build") return;
    const owner = this.ownerKey(file);
    const variables = this.deployment.get(owner) ?? new Map<string, Provision>();
    variables.set(name, { file, channel, state: "external" });
    this.deployment.set(owner, variables);
  }

  private inspectImage(file: string) {
    const cached = this.images.get(file);
    if (cached) return cached;
    const docker = this.ctx.parsed.dockerfile.get(file);
    const variables = new Map<string, Provision>();
    const image = {
      variables,
      unknown: !docker || !!docker.parseErrors.length || docker.stages.length !== 1,
    };
    this.images.set(file, image);
    for (const { instruction, value } of docker?.instructions ?? []) {
      if (instruction === "ARG") {
        if (variableName.test(value.split("=")[0] ?? "")) this.statistics.declarations++;
        continue;
      }
      if (instruction !== "ENV") continue;
      const assignments: Array<[string, string]> = [];
      const legacy = /^([A-Za-z_]\w*)\s+(.+)$/u.exec(value);
      if (legacy?.[1] && legacy[2]) assignments.push([legacy[1], legacy[2]]);
      else {
        const remaining = value.matchAll(
          /([A-Za-z_]\w*)=("[^"\\]*"|'[^']*'|[^\s"'\\]*)(?:\s+|$)/guy,
        );
        let consumed = 0;
        for (const entry of remaining) {
          consumed = entry.index + entry[0].length;
          assignments.push([entry[1]!, entry[2]!]);
        }
        if (consumed !== value.length) image.unknown = true;
      }
      if (!assignments.length) image.unknown = true;
      for (const [name, scalar] of assignments) {
        const literal = scalar.startsWith("'") || !scalar.includes("$");
        const empty = ["", "''", '""'].includes(scalar);
        if (!image.unknown)
          variables.set(name, {
            file,
            channel: "image",
            state: literal && !empty ? "supplied" : "external",
          });
        this.statistics.declarations++;
      }
    }
    return image;
  }

  async inspectServices() {
    for (const [file, compose] of this.ctx.compose) {
      if (!this.ctx.includes(file)) continue;
      for (const [name, raw] of Object.entries(compose.services)) {
        const config = record(raw);
        const build = record(config["build"]);
        const root = literalPath(
          posix.dirname(file),
          typeof config["build"] === "string"
            ? config["build"]
            : config["build"] && typeof config["build"] === "object"
              ? (build["context"] ?? ".")
              : undefined,
        );
        const command = config["command"];
        const entry =
          root && Array.isArray(command) && command.length === 2 && command[0] === "node"
            ? literalPath(root, command[1])
            : undefined;
        const dockerPath = root && literalPath(root, build["dockerfile"] ?? "Dockerfile");
        const docker = dockerPath ? this.ctx.parsed.dockerfile.get(dockerPath) : undefined;
        const exactStartup =
          !!entry &&
          !!docker &&
          !docker.parseErrors.length &&
          docker.stages.length === 1 &&
          docker.instructions.some(
            ({ instruction, value }) => instruction === "WORKDIR" && /^\/[\w/-]+$/u.test(value),
          ) &&
          docker.instructions.some(
            ({ instruction, value }) => instruction === "COPY" && value === ". ./",
          ) &&
          !docker.instructions.some(({ instruction }) =>
            ["ENTRYPOINT", "ONBUILD", "RUN", "ADD"].includes(instruction),
          ) &&
          !["entrypoint", "extends", "volumes"].some((key) => Object.hasOwn(config, key));
        const environmentFiles = serviceEnvironmentFiles(file, config["env_file"]);
        const variables = new Map<string, Provision>();
        const mappedNames = new Set<string>();
        const service: ServiceEnvironment = {
          file,
          name,
          exactStartup,
          variables,
          mappedNames,
          unknown: false,
          ...(entry ? { entry } : {}),
          ...(dockerPath ? { dockerfile: dockerPath } : {}),
        };
        this.services.push(service);
        if (entry && exactStartup) {
          const matching = this.servicesByEntry.get(entry) ?? [];
          matching.push(service);
          this.servicesByEntry.set(entry, matching);
        }

        if (dockerPath && docker) {
          const image = this.inspectImage(dockerPath);
          if (image.unknown) service.unknown = true;
          else for (const [key, provision] of image.variables) variables.set(key, provision);
        }
        for (const [name] of environmentMapping(build["args"])) {
          if (name) this.statistics.declarations++;
        }

        // Later env_file entries override earlier ones. Inline environment
        // declarations override both env_file and image defaults.
        for (const item of environmentFiles) {
          if (!item.path || item.unknown) {
            service.unknown = true;
            continue;
          }
          if (!this.ctx.entries.has(item.path)) {
            if (item.required) service.unknown = true;
            continue;
          }
          const parsed = await this.readFile(item.path);
          if (!parsed || parsed.parseErrors.length) service.unknown = true;
          for (const { name: key, hasDefault, interpolated } of parsed?.declarations ?? []) {
            variables.set(key, {
              file: item.path,
              channel: "file",
              state: hasDefault && (!interpolated || item.raw) ? "supplied" : "external",
            });
            this.statistics.declarations++;
          }
        }
        for (const [key, value] of environmentMapping(config["environment"])) {
          mappedNames.add(key);
          const refs = interpolation(value);
          for (const ref of refs)
            this.interpolation.push({ ...ref, channel: "interpolation", file, line: 1 });
          const state = refs.length
            ? refs.every(({ use }) => use === "defaulted")
              ? "defaulted"
              : "external"
            : (typeof value === "string" && value.includes("$")) ||
                value === null ||
                value === undefined
              ? "external"
              : value === ""
                ? "declared"
                : "supplied";
          variables.set(key, {
            state,
            file,
            channel: "mapping",
            ...(value === "" ? { empty: true } : {}),
          });
          this.statistics.declarations++;
        }
      }
    }
  }

  framework(manifest: string | undefined) {
    if (!manifest) return;
    if (this.frameworks.has(manifest)) return this.frameworks.get(manifest);
    const raw = record(this.ctx.parsed.json.get(manifest));
    let framework: "next" | "vite" | undefined;
    for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
      const value = record(raw[section]);
      if (Object.hasOwn(value, "next")) {
        framework = "next";
        break;
      }
      if (Object.hasOwn(value, "vite")) {
        framework = "vite";
        break;
      }
    }
    this.frameworks.set(manifest, framework);
    return framework;
  }

  referenceStatus(ref: LocatedReference): {
    state: EnvironmentState;
    evidence?: Provision;
    report?: true;
  } {
    const { name, channel, use, file } = ref;
    if (!name || use === "unsupported") return { state: "unsupported" };
    if (use === "defaulted" || use === "optional") return { state: use };
    if (channel === "interpolation") {
      const candidate = posix.join(posix.dirname(file), ".env");
      const declarations = this.declarations.get(this.ownerKey(candidate))?.get(name);
      const declaration = declarations?.find((item) => item.file === candidate);
      return declaration?.state === "supplied"
        ? { state: "supplied", evidence: declaration }
        : { state: "external" };
    }
    if (channel === "client-build" || (channel === "vite" && viteBuiltins.has(name)))
      return { state: "supplied" };
    const owner = this.ownerKey(file);
    const configured = this.servicesByEntry.get(file) ?? [];
    if (configured.length) {
      const provisions = configured.map(({ variables }) => variables.get(name));
      const first = provisions[0];
      if (
        ref.nonempty &&
        provisions.every((item) => item?.empty) &&
        configured.every(({ unknown }) => !unknown)
      )
        return { state: "requiredMissing", report: true, ...(first ? { evidence: first } : {}) };
      if (
        first &&
        provisions.every((item) => item?.state === first.state) &&
        configured.every(({ unknown }) => !unknown)
      )
        return { state: first.state, evidence: first };
      if (provisions.some(Boolean)) return { state: "ambiguous" };
      if (configured.some(({ unknown }) => unknown)) return { state: "external" };
    }
    const remote = this.deployment.get(owner)?.get(name);
    if (remote) return { state: "external", evidence: remote };
    const ownerDeclarations = this.declarations.get(owner);
    const options = ownerDeclarations?.get(name) ?? [];
    const manifest = sourceResolver(this.ctx).manifestFor(file);
    if (this.framework(manifest)) {
      const root = manifest ? posix.dirname(manifest) : ".";
      for (const filename of productionOrder) {
        const provision = options.find((item) => item.file === posix.join(root, filename));
        if (provision) return { state: provision.state, evidence: provision };
      }
    }
    if (options[0]) return { state: "declared", evidence: options[0] };
    if (ownerDeclarations?.size) return { state: "external", report: true };
    return { state: "external" };
  }

  link(ref: LocatedReference, state: EnvironmentState, evidence?: Provision) {
    const owner = this.ctx.owner(ref.file);
    const component = this.ctx.relationships.component("source", ref.file, ref.name ?? "", owner);
    if (!component) return;
    const target =
      evidence &&
      this.ctx.relationships.component(
        "environment-declaration",
        evidence.file,
        ref.name ?? "",
        this.ctx.owner(evidence.file),
      );
    if (evidence && !target) return;
    const resolution =
      state === "requiredMissing"
        ? "contradictory"
        : state === "supplied"
          ? "resolved"
          : state === "declared"
            ? "inferred"
            : state === "unsupported"
              ? "unsupported"
              : state === "ambiguous"
                ? "ambiguous"
                : state === "incomplete"
                  ? "incomplete"
                  : "unresolved";
    const reason = target
      ? "observed"
      : state === "unsupported"
        ? "unsupported-syntax"
        : state === "incomplete"
          ? "unreadable-evidence"
          : "missing-target";
    if (
      this.ctx.relationships.relate(
        "environment-provisioning",
        component,
        target,
        resolution,
        reason,
        evidence?.channel ?? ref.channel,
      )
    )
      this.statistics.relationships++;
  }
}

export const environmentDeclarationRule: DiagnosticRule = {
  id: "ENV-001",
  title: "Reference absent from inspected environment declarations",
  description:
    "Compare environment references with application-owned declarations and relevant deployment provenance.",
  category: "environment",
  severity: "warning",
  technologies: [
    "JavaScript",
    "TypeScript",
    "Python",
    "Next.js",
    "Vite",
    "Docker Compose",
    "GitHub Actions",
    "Vercel",
  ],
  impact: "A deployment that depends on inspected declarations alone may lack configuration.",
  recommendation: "Verify variable provisioning in the deployment environment or secret manager.",
  unavailableCode: "missing-evidence",
  unavailableReason:
    "Readable declaration evidence is incomplete for one or more application references.",
  applies: (ctx) =>
    ctx.compose.size > 0 ||
    ctx.parsed.dockerfile.size > 0 ||
    [...ctx.entries.values()].some(
      (entry) =>
        !entry.isDirectory &&
        (sourcePattern.test(entry.relativePath) ||
          envName.test(posix.basename(entry.relativePath))) &&
        ctx.includes(entry.relativePath),
    ),
  evaluate: async (ctx) => {
    const resolver = environmentResolver(ctx);
    await resolver.inspectDeclarations();
    await resolver.inspectServices();
    const refs = [...resolver.interpolation];
    for (const [file, entry] of ctx.entries) {
      if (
        entry.isDirectory ||
        !sourcePattern.test(file) ||
        /\.d\.[cm]?ts$/u.test(file) ||
        !ctx.includes(file)
      )
        continue;
      const parsed = await resolver.readSource(file);
      if (!parsed) {
        resolver.statistics.incomplete++;
        continue;
      }
      for (const item of parsed) refs.push({ ...item, file });
    }
    const observations: Observation[] = [];
    const reported = new Map<string | undefined, Set<string>>();
    let unknown = false;
    for (const ref of refs) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const { name, file, line, use } = ref;
      const { state, evidence, report } = resolver.referenceStatus(ref);
      resolver.statistics.references++;
      if (use === "required") resolver.statistics.required++;
      resolver.statistics[state]++;
      if (!["optional", "defaulted"].includes(state)) resolver.link(ref, state, evidence);
      if (
        ["unsupported", "ambiguous", "incomplete"].includes(state) ||
        (state === "external" && !report && evidence?.channel !== "mapping")
      )
        unknown = true;
      if (!report || !name) continue;
      const owner = ctx.owner(file);
      const names = reported.get(owner) ?? new Set<string>();
      if (names.has(name)) continue;
      names.add(name);
      reported.set(owner, names);
      observations.push({
        file,
        line,
        key: name,
        potential: true,
        detail:
          state === "requiredMissing"
            ? "The selected Compose environment mapping supplies an empty value for a required startup reference."
            : "A referenced variable is absent from the inspected declarations for its application. Runtime availability is unknown.",
        ...(state === "requiredMissing" && evidence
          ? {
              evidence: [
                {
                  file: evidence.file,
                  detail: "The effective static mapping overrides inherited environment defaults.",
                },
              ],
            }
          : {}),
      });
    }
    return {
      observations,
      environmentResolution: resolver.statistics,
      ...(unknown || resolver.statistics.incomplete ? { incomplete: true as const } : {}),
    };
  },
};

export const requiredEnvironmentFileRule: DiagnosticRule = {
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
  applies: (ctx) =>
    [...ctx.compose.values()].some(({ services }) =>
      Object.values(services).some((raw) => Object.hasOwn(record(raw), "env_file")),
    ),
  evaluate: async (ctx) => {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const [file, compose] of ctx.compose)
      for (const [service, raw] of Object.entries(compose.services))
        for (const { path, required, unknown, index } of serviceEnvironmentFiles(
          file,
          record(raw)["env_file"],
        )) {
          if (unknown) {
            incomplete = true;
            continue;
          }
          if (!required || !path) continue;
          const directory = ctx.entries.get(path)?.isDirectory;
          if (directory || (await ctx.missing(path)))
            observations.push({
              file,
              service,
              key: String(index),
              detail: directory
                ? "An explicitly required Compose environment-file path selects a directory."
                : "An explicitly required local environment file is missing from the workspace.",
              expected: "The required local Compose environment-file path resolves to a file.",
            });
        }
    return incomplete
      ? {
          observations,
          incomplete: true,
          reasonCode: "unsupported-syntax",
          reason: "A Compose environment-file declaration could not be resolved statically.",
        }
      : observations;
  },
};

export const environmentNameRule: DiagnosticRule = {
  id: "ENV-003",
  category: "environment",
  title: "Compose supplies a similar name for an explicitly required application variable",
  description:
    "Match a required environment reference in a local Node entry module to the selected Compose service mapping.",
  technologies: ["Node.js", "Docker Compose"],
  severity: "warning",
  impact:
    "The application may stop at startup if no external source supplies the required variable.",
  recommendation:
    "Compare the guarded variable with the Compose mapping and verify effective runtime provisioning.",
  applies: (ctx) => ctx.compose.size > 0,
  evaluate: async (ctx) => {
    const resolver = environmentResolver(ctx);
    if (!resolver.services.length) await resolver.inspectServices();
    const findings: Observation[] = [];
    for (const {
      entry,
      exactStartup,
      variables,
      unknown,
      mappedNames,
      file,
      dockerfile,
      name: service,
    } of resolver.services) {
      if (!entry || !dockerfile || !exactStartup || unknown || !mappedNames.size) continue;
      for (const { use, name, line, channel } of (await resolver.readSource(entry)) ?? []) {
        if (
          !name ||
          use !== "required" ||
          !["process", "schema"].includes(channel) ||
          variables.has(name) ||
          ![...mappedNames].some(
            (other) => other.toUpperCase().replaceAll("_", "") === name.replaceAll("_", ""),
          )
        )
          continue;
        findings.push({
          file: entry,
          service,
          line,
          key: file + ":" + name,
          potential: true,
          ...(sourceResolver(ctx).manifestFor(entry)
            ? { applicationFile: sourceResolver(ctx).manifestFor(entry)! }
            : {}),
          detail:
            "The selected startup source guards an environment name that differs from a similar name in the service mapping.",
          evidence: [
            {
              file,
              detail:
                "Compose selects the startup command and supplies the differently spelled key.",
            },
            { file: dockerfile, detail: "The single-stage image copies the local build context." },
          ],
        });
      }
    }
    return findings;
  },
};

export const publicEnvironmentRule: DiagnosticRule = {
  id: "SEC-001",
  title: "Sensitive-looking public-prefixed environment name",
  description: "Recognize literal environment references that may be embedded into client builds.",
  category: "security",
  severity: "warning",
  technologies: ["Next.js", "Vite", "React"],
  impact: "The variable may be embedded in a client bundle by frontend tooling.",
  recommendation:
    "Verify the variable is intentionally public. Keep credentials in server-only configuration.",
  verification: "Review which values the frontend build exports without printing sensitive values.",
  applies: (ctx) =>
    [...ctx.entries.values()].some(
      (entry) =>
        !entry.isDirectory &&
        sourcePattern.test(entry.relativePath) &&
        ctx.includes(entry.relativePath),
    ),
  evaluate: async (ctx) => {
    const resolver = environmentResolver(ctx);
    const observations: Observation[] = [];
    const names = new Set<string>();
    const candidates = new Set(
      ctx.intelligence.environment.referencedVariables.flatMap(({ name, referencedIn }) =>
        publicName.test(name) && secretName.test(name)
          ? referencedIn.map(({ relativePath }) => relativePath)
          : [],
      ),
    );
    for (const [file, entry] of ctx.entries) {
      if (
        !entry.isDirectory &&
        sourcePattern.test(file) &&
        ctx.includes(file) &&
        (resolver.exposureFiles.has(file) ||
          (!resolver.sources.has(file) &&
            (candidates.has(file) ||
              /\.[cm][jt]s$/u.test(file) ||
              /(?:^|\/)next\.config\./u.test(file))))
      ) {
        for (const { name, line, channel, credentialLiteral } of (await resolver.readSource(
          file,
        )) ?? []) {
          if (
            !name ||
            (channel !== "client-build" && !publicName.test(name)) ||
            (!credentialLiteral && !secretName.test(name)) ||
            names.has(name)
          )
            continue;
          names.add(name);
          observations.push({
            file,
            line,
            key: name,
            potential: true,
            detail: credentialLiteral
              ? "The static client build configuration embeds a credential-shaped literal. The value is withheld."
              : channel === "client-build"
                ? "The static Next.js build configuration maps a sensitive-looking name into the client environment."
                : "A public-prefixed variable name suggests credentials. The value was not inspected.",
          });
        }
      }
    }
    return observations;
  },
};
