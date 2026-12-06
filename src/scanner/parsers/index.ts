import { safeReadJson, safeReadText } from "../../utils/fs.js";
import type { CancellationToken } from "../../cli/utils/cancellation.js";
import type {
  FileInventory,
  ParsedFileCache,
  EnvFileResult,
  EnvVariable,
  EnvDeclaration,
  DockerfileResult,
  DockerfileStage,
  DockerInstruction,
  ComposeParseResult,
  ComposeService,
  ComposeNetwork,
  ComposeVolume,
} from "../types/index.js";

export async function parseJsonFile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<unknown> {
  cancellationToken.throwIfCancelled();
  return safeReadJson(filePath);
}

async function readYaml(text: string): Promise<unknown> {
  const yaml = await import("yaml");
  const document = yaml.parseDocument(text, { logLevel: "silent", prettyErrors: false });
  if (document.errors.length) throw new Error("Invalid YAML document.");
  return document.toJS();
}

export async function parseYamlFile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<unknown> {
  cancellationToken.throwIfCancelled();

  return readYaml(await safeReadText(filePath));
}

export async function parseTomlFile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<unknown> {
  cancellationToken.throwIfCancelled();

  const toml = await import("@iarna/toml");
  const text = await safeReadText(filePath);
  return toml.parse(text);
}

const ENV_LINE_REGEX = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
const ENV_COMMENT_REGEX = /^\s*#/;

export async function parseEnvFile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<EnvFileResult> {
  cancellationToken.throwIfCancelled();

  return parseEnvironmentText(await safeReadText(filePath));
}

export function parseEnvironmentText(text: string): EnvFileResult {
  const lines = text.split(/\r?\n/);

  const variables: EnvVariable[] = [];
  const declarations: EnvDeclaration[] = [];
  const parseErrors: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const lineNumber = i + 1;

    if (ENV_COMMENT_REGEX.test(line) || line.trim().length === 0) {
      continue;
    }

    const match = line.match(ENV_LINE_REGEX);
    if (!match || match[1] === undefined || match[2] === undefined) {
      parseErrors.push(`Line ${lineNumber}: Invalid format`);
      continue;
    }

    const name = match[1];
    const rawValue = match[2];
    const text = rawValue.trim();
    const quoted = /^(["'])(.*)\1(?:\s+#.*)?$/u.exec(text);
    const scalar = quoted?.[2] ?? text.replace(/(?:^|\s+)#.*$/u, "").trimEnd();
    const hasValue = scalar.length > 0;
    const interpolated = quoted?.[1] !== "'" && /(?<!\$)\$(?:\{|[A-Za-z_])/u.test(scalar);
    const isExport = line.trimStart().startsWith("export");

    variables.push({
      name,
      hasValue,
      isExport,
      line: lineNumber,
    });

    declarations.push({
      name,
      hasDefault: hasValue,
      ...(interpolated ? { interpolated: true } : {}),
      line: lineNumber,
    });
  }

  return {
    variables: Object.freeze(variables),
    declarations: Object.freeze(declarations),
    parseErrors: Object.freeze(parseErrors),
  };
}

const DOCKER_INSTRUCTION_REGEX =
  /^\s*(FROM|RUN|CMD|LABEL|MAINTAINER|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|STOPSIGNAL|HEALTHCHECK|SHELL)\s+(.*)$/i;

export async function parseDockerfile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<DockerfileResult> {
  cancellationToken.throwIfCancelled();

  const text = await safeReadText(filePath);
  return dockerfileInstructions(text);
}

export function dockerfileInstructions(text: string, continuations = false): DockerfileResult {
  const lines = text.split(/\r?\n/);

  const stages: DockerfileStage[] = [];
  const allInstructions: DockerInstruction[] = [];
  const parseErrors: string[] = [];

  let currentStageIndex = 0;
  let currentStageInstructions: DockerInstruction[] = [];
  let currentBaseImage = "";
  let currentStageName: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const lineNumber = i + 1;

    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }

    let logical = trimmed;
    if (continuations) {
      while (logical.endsWith("\\") && i + 1 < lines.length) {
        const next = lines[++i]!.trim();
        if (!next || next.startsWith("#")) continue;
        logical = logical.slice(0, -1) + " " + next;
      }
    }
    const match = logical.match(DOCKER_INSTRUCTION_REGEX);
    if (!match || match[1] === undefined || match[2] === undefined) {
      parseErrors.push(`Line ${lineNumber}: Unknown instruction`);
      continue;
    }

    const instruction = match[1];
    const value = match[2];
    const upperInstruction = instruction.toUpperCase();

    const dockerInstruction: DockerInstruction = {
      instruction: upperInstruction,
      value: value.trim(),
      line: lineNumber,
    };

    allInstructions.push(dockerInstruction);

    if (upperInstruction === "FROM") {
      if (currentStageIndex > 0 || currentStageInstructions.length > 0) {
        const stage: DockerfileStage =
          currentStageName !== undefined
            ? {
                index: currentStageIndex,
                baseImage: currentBaseImage,
                name: currentStageName,
                instructions: Object.freeze([...currentStageInstructions]),
              }
            : {
                index: currentStageIndex,
                baseImage: currentBaseImage,
                instructions: Object.freeze([...currentStageInstructions]),
              };
        stages.push(stage);
        currentStageInstructions = [];
      }

      const fromParts = value.trim().split(/\s+/);
      currentBaseImage = fromParts[0] ?? "";
      currentStageName = fromParts.includes("AS")
        ? fromParts[fromParts.indexOf("AS") + 1]
        : undefined;
      currentStageIndex++;
    } else {
      currentStageInstructions.push(dockerInstruction);
    }
  }

  if (currentStageIndex > 0 || currentStageInstructions.length > 0) {
    const stage: DockerfileStage =
      currentStageName !== undefined
        ? {
            index: currentStageIndex,
            baseImage: currentBaseImage,
            name: currentStageName,
            instructions: Object.freeze([...currentStageInstructions]),
          }
        : {
            index: currentStageIndex,
            baseImage: currentBaseImage,
            instructions: Object.freeze([...currentStageInstructions]),
          };
    stages.push(stage);
  }

  return {
    stages: Object.freeze(stages),
    instructions: Object.freeze(allInstructions),
    parseErrors: Object.freeze(parseErrors),
  };
}

export async function parseComposeFile(
  filePath: string,
  cancellationToken: CancellationToken,
): Promise<ComposeParseResult> {
  cancellationToken.throwIfCancelled();

  const parsed = await readYaml(await safeReadText(filePath));

  const parseErrors: string[] = [];
  const services: Record<string, ComposeService> = {};
  let version: string | undefined;
  let networks: Record<string, ComposeNetwork> | undefined;
  let volumes: Record<string, ComposeVolume> | undefined;

  if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj["version"] === "string") {
      version = obj["version"];
    }
    if (obj["services"] && typeof obj["services"] === "object") {
      for (const [name, config] of Object.entries(obj["services"] as Record<string, unknown>)) {
        if (config && typeof config === "object") {
          services[name] = config as ComposeService;
        }
      }
    }
    if (obj["networks"] && typeof obj["networks"] === "object") {
      networks = obj["networks"] as Record<string, ComposeNetwork>;
    }
    if (obj["volumes"] && typeof obj["volumes"] === "object") {
      volumes = obj["volumes"] as Record<string, ComposeVolume>;
    }
  }

  return {
    services,
    parseErrors: Object.freeze(parseErrors),
    ...(version ? { version } : {}),
    ...(networks ? { networks } : {}),
    ...(volumes ? { volumes } : {}),
  };
}

export async function populateParsedCache(
  inventory: FileInventory,
  _projectRoot: string,
  cancellationToken: CancellationToken,
): Promise<ParsedFileCache> {
  const json = new Map<string, unknown>();
  const yaml = new Map<string, unknown>();
  const toml = new Map<string, unknown>();
  const env = new Map<string, EnvFileResult>();
  const dockerfile = new Map<string, DockerfileResult>();

  const jsonFiles = inventory.filesByExtension.get(".json") ?? [];
  const yamlFiles = [
    ...(inventory.filesByExtension.get(".yaml") ?? []),
    ...(inventory.filesByExtension.get(".yml") ?? []),
  ];
  const tomlFiles = inventory.filesByExtension.get(".toml") ?? [];
  const envFiles = [
    ...(inventory.filesByExtension.get(".env") ?? []),
    ...(inventory.filesByExtension.get(".env.local") ?? []),
    ...(inventory.filesByExtension.get(".env.production") ?? []),
    ...(inventory.filesByExtension.get(".env.development") ?? []),
    ...(inventory.filesByExtension.get(".env.example") ?? []),
    ...(inventory.filesByExtension.get(".env.template") ?? []),
  ].filter((f) => f.relativePath.startsWith(".env"));
  const dockerFiles = inventory.filesByExtension.get(".dockerfile") ?? [];
  const composeFiles = yamlFiles.filter(
    (f) =>
      f.relativePath === "compose.yaml" ||
      f.relativePath === "compose.yml" ||
      f.relativePath === "docker-compose.yaml" ||
      f.relativePath === "docker-compose.yml" ||
      f.relativePath.startsWith("compose.") ||
      f.relativePath.startsWith("docker-compose."),
  );

  for (const file of jsonFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseJsonFile(file.absolutePath, cancellationToken);
      json.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  for (const file of yamlFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseYamlFile(file.absolutePath, cancellationToken);
      yaml.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  for (const file of tomlFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseTomlFile(file.absolutePath, cancellationToken);
      toml.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  for (const file of envFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseEnvFile(file.absolutePath, cancellationToken);
      env.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  for (const file of dockerFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseDockerfile(file.absolutePath, cancellationToken);
      dockerfile.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  const compose = new Map<string, ComposeParseResult>();
  for (const file of composeFiles) {
    cancellationToken.throwIfCancelled();
    try {
      const parsed = await parseComposeFile(file.absolutePath, cancellationToken);
      compose.set(file.relativePath, parsed);
    } catch {
      // Ignore parse errors
    }
  }

  return {
    json: Object.freeze(new Map(json)),
    yaml: Object.freeze(new Map(yaml)),
    toml: Object.freeze(new Map(toml)),
    env: Object.freeze(new Map(env)),
    dockerfile: Object.freeze(new Map(dockerfile)),
    compose: Object.freeze(new Map(compose)),
  };
}
