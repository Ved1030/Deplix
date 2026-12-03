import path from "node:path";
import type { ZodError } from "zod";
import {
  DEFAULT_CONFIG_FILENAME,
  DEFAULT_IGNORED_DIRECTORIES,
  DEFAULT_IGNORED_FILES,
  DEFAULT_SDK_LOG_LEVEL,
} from "../constants/index.js";
import { InvalidConfigurationError, InvalidInputError } from "../errors/index.js";
import { createDefaultPermissionSettings } from "../security/index.js";
import type {
  AiProviderConfig,
  DeplixConfig,
  DiagnosticSettings,
  PartialDeepConfig,
  RepairSettings,
} from "../types/index.js";

export type { DeplixConfig };
import { safeReadJson, statIfExists } from "../utils/fs.js";
import { assertWithinProject } from "../utils/paths.js";
import {
  configFileSchema,
  configOverridesSchema,
  resolvedConfigSchema,
  type ConfigFileInput,
  type ConfigOverridesInput,
} from "./schema.js";

/** Options accepted by {@link loadConfig}. */
export interface LoadConfigOptions {
  /** Absolute or relative project root. */
  projectPath: string;
  /** Explicit runtime overrides (highest precedence). */
  overrides?: PartialDeepConfig;
  /** Optional explicit configuration file path. Defaults to the project config. */
  configFilePath?: string;
}

interface PendingConfig {
  logging: DeplixConfig["logging"];
  ignoredDirectories: string[];
  ignoredFiles: string[];
  diagnostics: DiagnosticSettings;
  repairs: RepairSettings;
  permissions: DeplixConfig["permissions"];
  ai?: AiProviderConfig;
}

function createPendingConfig(): PendingConfig {
  return {
    logging: { level: DEFAULT_SDK_LOG_LEVEL, color: true },
    ignoredDirectories: [],
    ignoredFiles: [],
    diagnostics: {},
    repairs: { mode: "basic", requireApproval: true },
    permissions: createDefaultPermissionSettings(),
  };
}

function mergeAiConfig(
  current: AiProviderConfig | undefined,
  next: NonNullable<ConfigFileInput["ai"]>,
): AiProviderConfig {
  const merged: AiProviderConfig = { provider: next.provider };
  const model = next.model ?? current?.model;
  if (model !== undefined) merged.model = model;
  const apiKeyEnvVar = next.apiKeyEnvVar ?? current?.apiKeyEnvVar;
  if (apiKeyEnvVar !== undefined) merged.apiKeyEnvVar = apiKeyEnvVar;
  const baseUrl = next.baseUrl ?? current?.baseUrl;
  if (baseUrl !== undefined) merged.baseUrl = baseUrl;
  return merged;
}

function applyLayer(target: PendingConfig, layer: ConfigFileInput | ConfigOverridesInput): void {
  if (layer.logging?.level !== undefined) target.logging.level = layer.logging.level;
  if (layer.logging?.color !== undefined) target.logging.color = layer.logging.color;

  if (layer.ignoredDirectories !== undefined) {
    target.ignoredDirectories = [...layer.ignoredDirectories];
  }
  if (layer.ignoredFiles !== undefined) {
    target.ignoredFiles = [...layer.ignoredFiles];
  }

  if (layer.diagnostics?.enabledCategories !== undefined) {
    target.diagnostics.enabledCategories = [...layer.diagnostics.enabledCategories];
  }
  if (layer.diagnostics?.ignoreDirectories !== undefined) {
    target.diagnostics.ignoreDirectories = [...layer.diagnostics.ignoreDirectories];
  }
  if (layer.diagnostics?.ignoreFiles !== undefined) {
    target.diagnostics.ignoreFiles = [...layer.diagnostics.ignoreFiles];
  }

  if (layer.repairs?.mode !== undefined) target.repairs.mode = layer.repairs.mode;
  if (layer.repairs?.requireApproval !== undefined) {
    target.repairs.requireApproval = layer.repairs.requireApproval;
  }

  if (layer.permissions?.allowFileModification !== undefined) {
    target.permissions.allowFileModification = layer.permissions.allowFileModification;
  }
  if (layer.permissions?.allowCommandExecution !== undefined) {
    target.permissions.allowCommandExecution = layer.permissions.allowCommandExecution;
  }
  if (layer.permissions?.allowNetworkAccess !== undefined) {
    target.permissions.allowNetworkAccess = layer.permissions.allowNetworkAccess;
  }
  if (layer.permissions?.allowAiTransmission !== undefined) {
    target.permissions.allowAiTransmission = layer.permissions.allowAiTransmission;
  }

  if (layer.ai !== undefined) {
    target.ai = mergeAiConfig(target.ai, layer.ai);
  }
}

function cloneDiagnostics(source: DiagnosticSettings): DiagnosticSettings {
  const result: DiagnosticSettings = {};
  if (source.enabledCategories !== undefined) {
    result.enabledCategories = [...source.enabledCategories];
  }
  if (source.ignoreDirectories !== undefined) {
    result.ignoreDirectories = [...source.ignoreDirectories];
  }
  if (source.ignoreFiles !== undefined) {
    result.ignoreFiles = [...source.ignoreFiles];
  }
  return result;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function finalizeConfig(projectPath: string, pending: PendingConfig): DeplixConfig {
  const ignoredDirectories = unique([
    ...DEFAULT_IGNORED_DIRECTORIES,
    ...pending.ignoredDirectories,
    ...(pending.diagnostics.ignoreDirectories ?? []),
  ]);
  const ignoredFiles = unique([
    ...DEFAULT_IGNORED_FILES,
    ...pending.ignoredFiles,
    ...(pending.diagnostics.ignoreFiles ?? []),
  ]);

  const resolved: DeplixConfig = {
    projectPath,
    logging: { level: pending.logging.level, color: pending.logging.color },
    ignoredDirectories,
    ignoredFiles,
    diagnostics: cloneDiagnostics(pending.diagnostics),
    repairs: {
      mode: pending.repairs.mode,
      requireApproval: pending.repairs.requireApproval,
    },
    permissions: { ...pending.permissions },
    ...(pending.ai !== undefined ? { ai: pending.ai } : {}),
  };

  const validation = resolvedConfigSchema.safeParse(resolved);
  if (!validation.success) {
    throw new InvalidConfigurationError(
      `Resolved configuration failed validation: ${formatZodError(validation.error)}`,
    );
  }

  return resolved;
}

/** Builds the complete default configuration for a project root. */
export function createDefaultConfig(projectPath: string): DeplixConfig {
  return finalizeConfig(path.resolve(projectPath), createPendingConfig());
}

function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const location = issue.path.map(String).join(".") || "<root>";
      return `${location}: ${issue.message}`;
    })
    .join("; ");
}

function invalidConfig(message: string, error: ZodError): InvalidConfigurationError {
  return new InvalidConfigurationError(`${message}: ${formatZodError(error)}`, {
    cause: error,
    details: { issues: error.issues.map((issue) => issue.path.map(String).join(".")) },
  });
}

/**
 * Loads and validates configuration using the documented precedence:
 *
 *   1. Explicit runtime overrides.
 *   2. Project-level `deplix.config.json`.
 *   3. Built-in defaults.
 *
 * A missing project configuration file is not an error. Configuration is read as
 * JSON only; no JavaScript is executed. Default ignored directories and files
 * are always present in the resolved `ignoredDirectories` and `ignoredFiles`
 * lists.
 */
export async function loadConfig(options: LoadConfigOptions): Promise<DeplixConfig> {
  const projectPath = path.resolve(options.projectPath);
  const pending = createPendingConfig();
  const requestedConfigPath =
    options.configFilePath === undefined
      ? path.join(projectPath, DEFAULT_CONFIG_FILENAME)
      : path.resolve(projectPath, options.configFilePath);
  const configFilePath = await assertWithinProject(projectPath, requestedConfigPath);
  const configStats = await statIfExists(configFilePath);

  if (configStats !== undefined) {
    if (!configStats.isFile()) {
      throw new InvalidConfigurationError(
        `Configuration path is not a regular file: ${configFilePath}`,
      );
    }

    let fileContents: unknown;
    try {
      fileContents = await safeReadJson(configFilePath);
    } catch (error) {
      if (error instanceof InvalidInputError) {
        throw new InvalidConfigurationError(
          `Configuration file contains invalid JSON: ${configFilePath}`,
          { cause: error },
        );
      }
      throw error;
    }

    const parsedFile = configFileSchema.safeParse(fileContents);
    if (!parsedFile.success) {
      throw invalidConfig(`Invalid configuration file: ${configFilePath}`, parsedFile.error);
    }
    applyLayer(pending, parsedFile.data);
  }

  if (options.overrides !== undefined) {
    const parsedOverrides = configOverridesSchema.safeParse(options.overrides);
    if (!parsedOverrides.success) {
      throw invalidConfig("Invalid configuration overrides", parsedOverrides.error);
    }
    applyLayer(pending, parsedOverrides.data);
  }

  return finalizeConfig(projectPath, pending);
}
