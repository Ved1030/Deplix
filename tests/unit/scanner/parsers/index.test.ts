import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  parseJsonFile,
  parseYamlFile,
  parseTomlFile,
  parseEnvFile,
  parseDockerfile,
  parseComposeFile,
  populateParsedCache,
} from "../../../../src/scanner/parsers/index.js";
import { CancellationToken } from "../../../../src/cli/utils/cancellation.js";
import type { FileInventory, FileMetadata } from "../../../../src/scanner/types/index.js";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm } from "node:fs/promises";

function createMockFileInventory(overrides: Partial<FileInventory> = {}): FileInventory {
  const base: FileInventory = {
    projectRoot: "/test",
    entries: [],
    filesByExtension: new Map(),
    filesByDirectory: new Map(),
    stats: {
      totalFiles: 0,
      totalDirectories: 0,
      errors: 0,
      totalBytes: 0,
      scannedDirectories: 0,
      skippedEntries: 0,
    },
    ...overrides,
  };
  return base;
}

function createFileEntry(relativePath: string, absolutePath: string, size = 100): FileMetadata {
  const ext = path.extname(relativePath);
  return {
    relativePath,
    absolutePath,
    isDirectory: false,
    extension: ext,
    size,
    modifiedAt: Date.now(),
  };
}

describe("parsers/index.ts", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), "deplix-parser-test-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  const token = new CancellationToken();

  describe("parseJsonFile", () => {
    it("parses valid JSON", async () => {
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, '{"name": "test", "version": "1.0.0"}', "utf8");

      const result = await parseJsonFile(filePath, token);

      expect(result).toEqual({ name: "test", version: "1.0.0" });
    });

    it("parses JSON array", async () => {
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, "[1, 2, 3]", "utf8");

      const result = await parseJsonFile(filePath, token);

      expect(result).toEqual([1, 2, 3]);
    });

    it("parses empty object", async () => {
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, "{}", "utf8");

      const result = await parseJsonFile(filePath, token);

      expect(result).toEqual({});
    });

    it("throws on malformed JSON", async () => {
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, "{ invalid json }", "utf8");

      await expect(parseJsonFile(filePath, token)).rejects.toThrow();
    });

    it("throws on empty file", async () => {
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, "", "utf8");

      await expect(parseJsonFile(filePath, token)).rejects.toThrow();
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, "test.json");
      await writeFile(filePath, "{}", "utf8");

      await expect(parseJsonFile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("parseYamlFile", () => {
    it("parses valid YAML", async () => {
      const filePath = path.join(tempDir, "test.yaml");
      await writeFile(filePath, "name: test\nversion: 1.0.0", "utf8");

      const result = await parseYamlFile(filePath, token);

      expect(result).toEqual({ name: "test", version: "1.0.0" });
    });

    it("parses YAML with nested objects", async () => {
      const filePath = path.join(tempDir, "test.yaml");
      await writeFile(
        filePath,
        "services:\n  web:\n    image: nginx\n    ports:\n      - 80:80",
        "utf8",
      );

      const result = await parseYamlFile(filePath, token);

      expect(result).toEqual({
        services: {
          web: { image: "nginx", ports: ["80:80"] },
        },
      });
    });

    it("parses YAML array", async () => {
      const filePath = path.join(tempDir, "test.yaml");
      await writeFile(filePath, "- item1\n- item2\n- item3", "utf8");

      const result = await parseYamlFile(filePath, token);

      expect(result).toEqual(["item1", "item2", "item3"]);
    });

    it("throws on malformed YAML", async () => {
      const filePath = path.join(tempDir, "test.yaml");
      await writeFile(filePath, "invalid: [unclosed", "utf8");

      await expect(parseYamlFile(filePath, token)).rejects.toThrow();
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, "test.yaml");
      await writeFile(filePath, "test: value", "utf8");

      await expect(parseYamlFile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("parseTomlFile", () => {
    it("parses valid TOML", async () => {
      const filePath = path.join(tempDir, "test.toml");
      await writeFile(filePath, 'name = "test"\nversion = "1.0.0"', "utf8");

      const result = await parseTomlFile(filePath, token);

      expect(result).toEqual({ name: "test", version: "1.0.0" });
    });

    it("parses TOML with tables", async () => {
      const filePath = path.join(tempDir, "test.toml");
      await writeFile(filePath, '[package]\nname = "test"\nversion = "1.0.0"', "utf8");

      const result = await parseTomlFile(filePath, token);

      expect(result).toEqual({ package: { name: "test", version: "1.0.0" } });
    });

    it("parses TOML array", async () => {
      const filePath = path.join(tempDir, "test.toml");
      await writeFile(filePath, 'items = ["a", "b", "c"]', "utf8");

      const result = await parseTomlFile(filePath, token);

      expect(result).toEqual({ items: ["a", "b", "c"] });
    });

    it("throws on malformed TOML", async () => {
      const filePath = path.join(tempDir, "test.toml");
      await writeFile(filePath, "invalid = ", "utf8");

      await expect(parseTomlFile(filePath, token)).rejects.toThrow();
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, "test.toml");
      await writeFile(filePath, 'name = "test"', "utf8");

      await expect(parseTomlFile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("parseEnvFile", () => {
    it("parses simple key=value pairs", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=value1\nKEY2=value2", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables).toHaveLength(2);
      expect(result.variables[0]).toEqual({
        name: "KEY1",
        hasValue: true,
        isExport: false,
        line: 1,
      });
      expect(result.variables[1]).toEqual({
        name: "KEY2",
        hasValue: true,
        isExport: false,
        line: 2,
      });
    });

    it("parses export KEY=value", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "export KEY1=value1", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables[0]?.isExport).toBe(true);
    });

    it("parses quoted values", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=\"value with spaces\"\nKEY2='single quotes'", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables[0]?.hasValue).toBe(true);
      expect(result.variables[1]?.hasValue).toBe(true);
    });

    it("parses empty values", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "EMPTY_KEY=\nKEY_WITH_VALUE=value", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables[0]?.hasValue).toBe(false);
      expect(result.variables[1]?.hasValue).toBe(true);
    });

    it("skips comments", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "# This is a comment\nKEY1=value1\n# Another comment", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables).toHaveLength(1);
      expect(result.variables[0]?.name).toBe("KEY1");
    });

    it("skips empty lines", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=value1\n\nKEY2=value2", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables).toHaveLength(2);
    });

    it("handles lines with only whitespace", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=value1\n   \nKEY2=value2", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables).toHaveLength(2);
    });

    it("includes parse errors for invalid lines", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "INVALID LINE\nKEY=value", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.parseErrors).toHaveLength(1);
      expect(result.parseErrors[0]).toContain("Line 1");
    });

    it("tracks line numbers correctly", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=value1\nKEY2=value2\nKEY3=value3", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.variables[0]?.line).toBe(1);
      expect(result.variables[1]?.line).toBe(2);
      expect(result.variables[2]?.line).toBe(3);
    });

    it("returns declarations with hasDefault", async () => {
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY1=value1\nKEY2=", "utf8");

      const result = await parseEnvFile(filePath, token);

      expect(result.declarations).toHaveLength(2);
      expect(result.declarations[0]).toEqual({ name: "KEY1", hasDefault: true, line: 1 });
      expect(result.declarations[1]).toEqual({ name: "KEY2", hasDefault: false, line: 2 });
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, ".env");
      await writeFile(filePath, "KEY=value", "utf8");

      await expect(parseEnvFile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("parseDockerfile", () => {
    it("parses simple Dockerfile", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, 'FROM node:20\nCMD ["node", "app.js"]', "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.stages).toHaveLength(1);
      expect(result.stages[0]?.baseImage).toBe("node:20");
      expect(result.instructions).toHaveLength(2);
      expect(result.instructions[0]?.instruction).toBe("FROM");
      expect(result.instructions[1]?.instruction).toBe("CMD");
    });

    it("parses multi-stage Dockerfile", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(
        filePath,
        "FROM node:20 AS builder\nRUN npm install\nFROM nginx\nCOPY --from=builder /app /app",
        "utf8",
      );

      const result = await parseDockerfile(filePath, token);

      expect(result.stages).toHaveLength(2);
      expect(result.stages[0]?.name).toBe("builder");
      expect(result.stages[0]?.baseImage).toBe("node:20");
      expect(result.stages[1]?.baseImage).toBe("nginx");
    });

    it("parses various instructions", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(
        filePath,
        'FROM node:20\nRUN npm install\nENV NODE_ENV=production\nEXPOSE 3000\nVOLUME /data\nWORKDIR /app\nUSER node\nENTRYPOINT ["node"]\nCMD ["app.js"]',
        "utf8",
      );

      const result = await parseDockerfile(filePath, token);

      const instructionTypes = result.instructions.map((i) => i.instruction);
      expect(instructionTypes).toContain("FROM");
      expect(instructionTypes).toContain("RUN");
      expect(instructionTypes).toContain("ENV");
      expect(instructionTypes).toContain("EXPOSE");
      expect(instructionTypes).toContain("VOLUME");
      expect(instructionTypes).toContain("WORKDIR");
      expect(instructionTypes).toContain("USER");
      expect(instructionTypes).toContain("ENTRYPOINT");
      expect(instructionTypes).toContain("CMD");
    });

    it("skips comments", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, '# Comment\nFROM node:20\n# Another comment\nCMD ["node"]', "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.instructions).toHaveLength(2);
    });

    it("skips empty lines", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, 'FROM node:20\n\n\nCMD ["node"]', "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.instructions).toHaveLength(2);
    });

    it("includes parse errors for unknown instructions", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, "FROM node:20\nINVALID_INSTRUCTION", "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.parseErrors).toHaveLength(1);
      expect(result.parseErrors[0]).toContain("Unknown instruction");
    });

    it("tracks line numbers", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, 'FROM node:20\nRUN npm install\nCMD ["node"]', "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.instructions[0]?.line).toBe(1);
      expect(result.instructions[1]?.line).toBe(2);
      expect(result.instructions[2]?.line).toBe(3);
    });

    it("handles ARG instruction", async () => {
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, "ARG BUILD_VERSION=1.0\nFROM node:20", "utf8");

      const result = await parseDockerfile(filePath, token);

      expect(result.instructions[0]?.instruction).toBe("ARG");
      expect(result.instructions[0]?.value).toBe("BUILD_VERSION=1.0");
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, "Dockerfile");
      await writeFile(filePath, "FROM node:20", "utf8");

      await expect(parseDockerfile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("parseComposeFile", () => {
    it("parses valid compose file", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(
        filePath,
        'services:\n  web:\n    image: nginx\n    ports:\n      - "80:80"',
        "utf8",
      );

      const result = await parseComposeFile(filePath, token);

      expect(result.services).toHaveProperty("web");
      expect(result.services["web"]?.image).toBe("nginx");
      expect(result.services["web"]?.ports).toEqual(["80:80"]);
    });

    it("parses compose with version", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(filePath, "version: '3.8'\nservices:\n  web:\n    image: nginx", "utf8");

      const result = await parseComposeFile(filePath, token);

      expect(result.version).toBe("3.8");
    });

    it("parses compose with networks", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(
        filePath,
        "services:\n  web:\n    image: nginx\nnetworks:\n  frontend:\n    driver: bridge",
        "utf8",
      );

      const result = await parseComposeFile(filePath, token);

      expect(result.networks).toHaveProperty("frontend");
      expect(result.networks?.["frontend"]?.driver).toBe("bridge");
    });

    it("parses compose with volumes", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(
        filePath,
        "services:\n  db:\n    image: postgres\nvolumes:\n  pgdata:",
        "utf8",
      );

      const result = await parseComposeFile(filePath, token);

      expect(result.volumes).toHaveProperty("pgdata");
    });

    it("handles multiple services", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(
        filePath,
        "services:\n  web:\n    image: nginx\n  api:\n    image: node\n  db:\n    image: postgres",
        "utf8",
      );

      const result = await parseComposeFile(filePath, token);

      expect(Object.keys(result.services)).toHaveLength(3);
    });

    it("returns empty services for missing services key", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(filePath, "version: '3.8'", "utf8");

      const result = await parseComposeFile(filePath, token);

      expect(Object.keys(result.services)).toHaveLength(0);
    });

    it("handles empty file", async () => {
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(filePath, "", "utf8");

      const result = await parseComposeFile(filePath, token);

      expect(Object.keys(result.services)).toHaveLength(0);
    });

    it("respects cancellation", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const filePath = path.join(tempDir, "compose.yaml");
      await writeFile(filePath, "services:\n  web:\n    image: nginx", "utf8");

      await expect(parseComposeFile(filePath, cancelledToken)).rejects.toThrow(/cancelled/i);
    });
  });

  describe("populateParsedCache", () => {
    it("returns empty cache for empty inventory", async () => {
      const inventory = createMockFileInventory();

      const result = await populateParsedCache(inventory, "/test", token);

      expect(result.json.size).toBe(0);
      expect(result.yaml.size).toBe(0);
      expect(result.toml.size).toBe(0);
      expect(result.env.size).toBe(0);
      expect(result.dockerfile.size).toBe(0);
      expect(result.compose.size).toBe(0);
    });

    it("parses JSON files", async () => {
      const packageJsonPath = path.join(tempDir, "package.json");
      await writeFile(packageJsonPath, '{"name": "test"}', "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("package.json", packageJsonPath)],
        filesByExtension: new Map([[".json", [createFileEntry("package.json", packageJsonPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.json.has("package.json")).toBe(true);
      expect(result.json.get("package.json")).toEqual({ name: "test" });
    });

    it("parses YAML files", async () => {
      const yamlPath = path.join(tempDir, "config.yaml");
      await writeFile(yamlPath, "key: value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("config.yaml", yamlPath)],
        filesByExtension: new Map([[".yaml", [createFileEntry("config.yaml", yamlPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.yaml.has("config.yaml")).toBe(true);
      expect(result.yaml.get("config.yaml")).toEqual({ key: "value" });
    });

    it("parses YML files", async () => {
      const ymlPath = path.join(tempDir, "config.yml");
      await writeFile(ymlPath, "key: value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("config.yml", ymlPath)],
        filesByExtension: new Map([[".yml", [createFileEntry("config.yml", ymlPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.yaml.has("config.yml")).toBe(true);
    });

    it("parses TOML files", async () => {
      const tomlPath = path.join(tempDir, "config.toml");
      await writeFile(tomlPath, 'key = "value"', "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("config.toml", tomlPath)],
        filesByExtension: new Map([[".toml", [createFileEntry("config.toml", tomlPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.toml.has("config.toml")).toBe(true);
    });

    it("parses .env files", async () => {
      const envPath = path.join(tempDir, ".env");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env", envPath)],
        filesByExtension: new Map([[".env", [createFileEntry(".env", envPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env")).toBe(true);
      expect(result.env.get(".env")?.variables).toHaveLength(1);
    });

    it("parses .env.local files", async () => {
      const envPath = path.join(tempDir, ".env.local");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env.local", envPath)],
        filesByExtension: new Map([[".env.local", [createFileEntry(".env.local", envPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env.local")).toBe(true);
    });

    it("parses .env.production files", async () => {
      const envPath = path.join(tempDir, ".env.production");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env.production", envPath)],
        filesByExtension: new Map([
          [".env.production", [createFileEntry(".env.production", envPath)]],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env.production")).toBe(true);
    });

    it("parses .env.development files", async () => {
      const envPath = path.join(tempDir, ".env.development");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env.development", envPath)],
        filesByExtension: new Map([
          [".env.development", [createFileEntry(".env.development", envPath)]],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env.development")).toBe(true);
    });

    it("parses .env.example files", async () => {
      const envPath = path.join(tempDir, ".env.example");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env.example", envPath)],
        filesByExtension: new Map([[".env.example", [createFileEntry(".env.example", envPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env.example")).toBe(true);
    });

    it("parses .env.template files", async () => {
      const envPath = path.join(tempDir, ".env.template");
      await writeFile(envPath, "KEY=value", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry(".env.template", envPath)],
        filesByExtension: new Map([[".env.template", [createFileEntry(".env.template", envPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.env.has(".env.template")).toBe(true);
    });

    it("parses Dockerfile", async () => {
      const dockerPath = path.join(tempDir, "Dockerfile");
      await writeFile(dockerPath, "FROM node:20", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("Dockerfile", dockerPath)],
        filesByExtension: new Map([[".dockerfile", [createFileEntry("Dockerfile", dockerPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.dockerfile.has("Dockerfile")).toBe(true);
    });

    it("parses compose.yaml", async () => {
      const composePath = path.join(tempDir, "compose.yaml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("compose.yaml", composePath)],
        filesByExtension: new Map([[".yaml", [createFileEntry("compose.yaml", composePath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("compose.yaml")).toBe(true);
    });

    it("parses compose.yml", async () => {
      const composePath = path.join(tempDir, "compose.yml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("compose.yml", composePath)],
        filesByExtension: new Map([[".yml", [createFileEntry("compose.yml", composePath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("compose.yml")).toBe(true);
    });

    it("parses docker-compose.yaml", async () => {
      const composePath = path.join(tempDir, "docker-compose.yaml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("docker-compose.yaml", composePath)],
        filesByExtension: new Map([
          [".yaml", [createFileEntry("docker-compose.yaml", composePath)]],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("docker-compose.yaml")).toBe(true);
    });

    it("parses docker-compose.yml", async () => {
      const composePath = path.join(tempDir, "docker-compose.yml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("docker-compose.yml", composePath)],
        filesByExtension: new Map([[".yml", [createFileEntry("docker-compose.yml", composePath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("docker-compose.yml")).toBe(true);
    });

    it("parses compose.*.yaml files", async () => {
      const composePath = path.join(tempDir, "compose.staging.yaml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("compose.staging.yaml", composePath)],
        filesByExtension: new Map([
          [".yaml", [createFileEntry("compose.staging.yaml", composePath)]],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("compose.staging.yaml")).toBe(true);
    });

    it("parses docker-compose.*.yaml files", async () => {
      const composePath = path.join(tempDir, "docker-compose.prod.yaml");
      await writeFile(composePath, "services:\n  web:\n    image: nginx", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("docker-compose.prod.yaml", composePath)],
        filesByExtension: new Map([
          [".yaml", [createFileEntry("docker-compose.prod.yaml", composePath)]],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.compose.has("docker-compose.prod.yaml")).toBe(true);
    });

    it("ignores parse errors and continues", async () => {
      const validJsonPath = path.join(tempDir, "valid.json");
      const invalidJsonPath = path.join(tempDir, "invalid.json");
      await writeFile(validJsonPath, '{"valid": true}', "utf8");
      await writeFile(invalidJsonPath, "{ invalid }", "utf8");

      const inventory = createMockFileInventory({
        entries: [
          createFileEntry("valid.json", validJsonPath),
          createFileEntry("invalid.json", invalidJsonPath),
        ],
        filesByExtension: new Map([
          [
            ".json",
            [
              createFileEntry("valid.json", validJsonPath),
              createFileEntry("invalid.json", invalidJsonPath),
            ],
          ],
        ]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(result.json.has("valid.json")).toBe(true);
      expect(result.json.has("invalid.json")).toBe(false);
    });

    it("respects cancellation during parsing", async () => {
      const cancelledToken = new CancellationToken();
      cancelledToken.cancel();
      const jsonPath = path.join(tempDir, "test.json");
      await writeFile(jsonPath, "{}", "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("test.json", jsonPath)],
        filesByExtension: new Map([[".json", [createFileEntry("test.json", jsonPath)]]]),
      });

      await expect(populateParsedCache(inventory, tempDir, cancelledToken)).rejects.toThrow(
        /cancelled/i,
      );
    });

    it("returns frozen maps", async () => {
      const jsonPath = path.join(tempDir, "test.json");
      await writeFile(jsonPath, '{"test": true}', "utf8");

      const inventory = createMockFileInventory({
        entries: [createFileEntry("test.json", jsonPath)],
        filesByExtension: new Map([[".json", [createFileEntry("test.json", jsonPath)]]]),
      });

      const result = await populateParsedCache(inventory, tempDir, token);

      expect(Object.isFrozen(result.json)).toBe(true);
      expect(Object.isFrozen(result.yaml)).toBe(true);
      expect(Object.isFrozen(result.toml)).toBe(true);
      expect(Object.isFrozen(result.env)).toBe(true);
      expect(Object.isFrozen(result.dockerfile)).toBe(true);
      expect(Object.isFrozen(result.compose)).toBe(true);
    });
  });
});
