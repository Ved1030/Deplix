import { z } from "zod";
import { AI_PROVIDER_IDS, REPAIR_MODES } from "../constants/index.js";

const nonEmptyString = z.string().min(1);
const stringList = z.array(nonEmptyString);
const environmentVariableName = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Must be a valid environment variable name.");

export const logLevelSchema = z.enum(["debug", "info", "warn", "error", "silent"]);

export const loggingConfigSchema = z.strictObject({
  level: logLevelSchema.optional(),
  color: z.boolean().optional(),
});

export const diagnosticSettingsSchema = z.strictObject({
  enabledCategories: stringList.optional(),
  ignoreDirectories: stringList.optional(),
  ignoreFiles: stringList.optional(),
});

export const repairSettingsSchema = z.strictObject({
  mode: z.enum(REPAIR_MODES).optional(),
  requireApproval: z.boolean().optional(),
});

export const permissionSettingsSchema = z.strictObject({
  allowFileModification: z.boolean().optional(),
  allowCommandExecution: z.boolean().optional(),
  allowNetworkAccess: z.boolean().optional(),
  allowAiTransmission: z.boolean().optional(),
});

export const aiProviderConfigSchema = z.strictObject({
  provider: z.enum(AI_PROVIDER_IDS),
  model: nonEmptyString.optional(),
  apiKeyEnvVar: environmentVariableName.optional(),
  baseUrl: z.url().optional(),
});

const configFileShape = {
  logging: loggingConfigSchema.optional(),
  ignoredDirectories: stringList.optional(),
  ignoredFiles: stringList.optional(),
  diagnostics: diagnosticSettingsSchema.optional(),
  repairs: repairSettingsSchema.optional(),
  permissions: permissionSettingsSchema.optional(),
  ai: aiProviderConfigSchema.optional(),
};

/** Runtime schema for a project-level `deplix.config.json` file. */
export const configFileSchema = z.strictObject({
  $schema: z.string().optional(),
  ...configFileShape,
});

/** Runtime schema for explicit configuration overrides. */
export const configOverridesSchema = z.strictObject(configFileShape);

/** Runtime schema for a fully resolved configuration object. */
export const resolvedConfigSchema = z.strictObject({
  projectPath: nonEmptyString,
  logging: z.strictObject({
    level: logLevelSchema,
    color: z.boolean(),
  }),
  ignoredDirectories: z.array(z.string()),
  ignoredFiles: z.array(z.string()),
  diagnostics: z.strictObject({
    enabledCategories: z.array(z.string()).optional(),
    ignoreDirectories: z.array(z.string()).optional(),
    ignoreFiles: z.array(z.string()).optional(),
  }),
  repairs: z.strictObject({
    mode: z.enum(REPAIR_MODES),
    requireApproval: z.boolean(),
  }),
  permissions: z.strictObject({
    allowFileModification: z.boolean(),
    allowCommandExecution: z.boolean(),
    allowNetworkAccess: z.boolean(),
    allowAiTransmission: z.boolean(),
  }),
  ai: aiProviderConfigSchema.optional(),
});

/** Shape of a validated project configuration file. */
export type ConfigFileInput = z.infer<typeof configFileSchema>;

/** Shape of validated explicit configuration overrides. */
export type ConfigOverridesInput = z.infer<typeof configOverridesSchema>;
