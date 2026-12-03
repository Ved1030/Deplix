import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultConfig, loadConfig } from "../../src/config/index.js";
import { DEFAULT_CONFIG_FILENAME, DEFAULT_SDK_LOG_LEVEL } from "../../src/constants/index.js";
import { InvalidConfigurationError } from "../../src/errors/index.js";
import type { PartialDeepConfig } from "../../src/types/index.js";
import { createTempDir, removeTempDir, writeJsonFile, writeTextFile } from "../helpers/temp.js";

const tempDirs: string[] = [];

async function makeProject(): Promise<string> {
  const directory = await createTempDir("deplix-config-");
  tempDirs.push(directory);
  return directory;
}

async function writeProjectConfig(projectPath: string, value: unknown): Promise<void> {
  await writeJsonFile(join(projectPath, DEFAULT_CONFIG_FILENAME), value);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => removeTempDir(directory)));
});

describe("createDefaultConfig", () => {
  it("returns safe defaults", async () => {
    const projectPath = await makeProject();
    const config = createDefaultConfig(projectPath);

    expect(config.logging.level).toBe(DEFAULT_SDK_LOG_LEVEL);
    expect(config.logging.color).toBe(true);
    expect(config.ignoredDirectories).toContain("node_modules");
    expect(config.ignoredDirectories).toContain(".git");
    expect(config.ignoredFiles).toContain("package-lock.json");
    expect(config.repairs).toEqual({ mode: "basic", requireApproval: true });
    expect(config.permissions).toEqual({
      allowFileModification: false,
      allowCommandExecution: false,
      allowNetworkAccess: false,
      allowAiTransmission: false,
    });
    expect(config.diagnostics).toEqual({});
    expect(config.ai).toBeUndefined();
  });
});

describe("loadConfig", () => {
  it("uses defaults when the configuration file is missing", async () => {
    const projectPath = await makeProject();
    const config = await loadConfig({ projectPath });

    expect(config.projectPath).toBe(projectPath);
    expect(config.logging.level).toBe(DEFAULT_SDK_LOG_LEVEL);
  });

  it("loads and normalizes a valid project configuration", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, {
      $schema: "https://example.invalid/deplix.schema.json",
      logging: { level: "info", color: false },
      ignoredDirectories: ["custom-dir"],
      ignoredFiles: ["custom.lock"],
      diagnostics: {
        enabledCategories: ["frontend"],
        ignoreDirectories: ["generated"],
        ignoreFiles: ["generated.json"],
      },
      repairs: { mode: "ai", requireApproval: false },
      permissions: { allowFileModification: true },
      ai: {
        provider: "openai",
        model: "example-model",
        apiKeyEnvVar: "OPENAI_API_KEY",
        baseUrl: "https://api.example.invalid",
      },
    });

    const config = await loadConfig({ projectPath });

    expect(config.logging).toEqual({ level: "info", color: false });
    expect(config.ignoredDirectories).toContain("node_modules");
    expect(config.ignoredDirectories).toContain("custom-dir");
    expect(config.ignoredDirectories).toContain("generated");
    expect(config.ignoredFiles).toContain("custom.lock");
    expect(config.ignoredFiles).toContain("generated.json");
    expect(config.diagnostics.enabledCategories).toEqual(["frontend"]);
    expect(config.repairs).toEqual({ mode: "ai", requireApproval: false });
    expect(config.permissions.allowFileModification).toBe(true);
    expect(config.permissions.allowCommandExecution).toBe(false);
    expect(config.ai).toEqual({
      provider: "openai",
      model: "example-model",
      apiKeyEnvVar: "OPENAI_API_KEY",
      baseUrl: "https://api.example.invalid",
    });
  });

  it("applies explicit overrides above the project file", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, {
      logging: { level: "warn" },
      repairs: { mode: "ai" },
      ignoredDirectories: ["from-file"],
    });

    const config = await loadConfig({
      projectPath,
      overrides: {
        logging: { level: "debug" },
        repairs: { requireApproval: false },
        ignoredDirectories: ["from-override"],
      },
    });

    expect(config.logging.level).toBe("debug");
    expect(config.repairs.mode).toBe("ai");
    expect(config.repairs.requireApproval).toBe(false);
    expect(config.ignoredDirectories).toContain("from-override");
    expect(config.ignoredDirectories).not.toContain("from-file");
    expect(config.ignoredDirectories).toContain("node_modules");
  });

  it("merges AI provider settings across layers", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, {
      ai: { provider: "openai", model: "from-file", apiKeyEnvVar: "OPENAI_API_KEY" },
    });

    const config = await loadConfig({
      projectPath,
      overrides: { ai: { provider: "openai", baseUrl: "http://localhost:1234" } },
    });

    expect(config.ai).toEqual({
      provider: "openai",
      model: "from-file",
      apiKeyEnvVar: "OPENAI_API_KEY",
      baseUrl: "http://localhost:1234",
    });
  });

  it("rejects unknown configuration keys", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, { unknownOption: true });

    await expect(loadConfig({ projectPath })).rejects.toBeInstanceOf(InvalidConfigurationError);
  });

  it("rejects raw AI credentials in project configuration", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, {
      ai: { provider: "openai", apiKey: "should-not-be-stored" },
    });

    await expect(loadConfig({ projectPath })).rejects.toBeInstanceOf(InvalidConfigurationError);
  });

  it("rejects invalid JSON with a configuration error", async () => {
    const projectPath = await makeProject();
    await writeTextFile(join(projectPath, DEFAULT_CONFIG_FILENAME), "{ not valid json");

    await expect(loadConfig({ projectPath })).rejects.toBeInstanceOf(InvalidConfigurationError);
  });

  it("rejects invalid values with a configuration error", async () => {
    const projectPath = await makeProject();
    await writeProjectConfig(projectPath, { logging: { level: "verbose" } });

    await expect(loadConfig({ projectPath })).rejects.toBeInstanceOf(InvalidConfigurationError);
  });

  it("rejects invalid explicit overrides", async () => {
    const projectPath = await makeProject();
    const overrides = { unknownOverride: true } as unknown as PartialDeepConfig;

    await expect(loadConfig({ projectPath, overrides })).rejects.toBeInstanceOf(
      InvalidConfigurationError,
    );
  });

  it("validates the resolved configuration at runtime", async () => {
    const projectPath = await makeProject();
    const config = await loadConfig({ projectPath });

    expect(config.projectPath).toBe(projectPath);
    expect(Array.isArray(config.ignoredDirectories)).toBe(true);
    expect(Array.isArray(config.ignoredFiles)).toBe(true);
  });
});
