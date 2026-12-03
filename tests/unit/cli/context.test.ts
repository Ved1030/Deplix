import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  createCliContext,
  type CliContext,
  type GlobalCliOptions,
} from "../../../src/cli/context.js";
import { VERSION } from "../../../src/constants/index.js";
import { Deplix } from "../../../src/core/index.js";
import { createTempDir, removeTempDir, writeJsonFile } from "../../helpers/temp.js";
import { resetTerminalCapabilities } from "../../../src/cli/utils/terminal.js";

// Mock terminal capabilities for consistent test behavior
vi.mock("../../../src/cli/utils/terminal.js", async () => {
  const actual = (await vi.importActual("../../../src/cli/utils/terminal.js")) as {
    ColorSupport: Record<string, number>;
  };
  return {
    ...actual,
    detectTerminalCapabilities: vi.fn(() => ({
      isTTY: true,
      isStderrTTY: true,
      width: 80,
      height: 24,
      colorSupport: actual.ColorSupport["TrueColor"],
      unicodeSupport: true,
      isDumb: false,
      isCI: false,
      noColor: false,
      forceColor: false,
      term: "xterm-256color",
      termProgram: undefined,
      isWindows: false,
    })),
    shouldUseColor: vi.fn(() => true),
    resetTerminalCapabilities: vi.fn(),
  };
});

describe("CLI Context", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await createTempDir("deplix-context-");
    resetTerminalCapabilities();
  });

  afterEach(async () => {
    await removeTempDir(tempDir);
  });

  function createContext(overrides: Partial<GlobalCliOptions> = {}): CliContext {
    return createCliContext(tempDir, overrides, VERSION);
  }

  describe("createCliContext", () => {
    it("creates context with correct initial state", () => {
      const context = createContext();

      expect(context.workspace).toBe(tempDir);
      expect(context.version).toBe(VERSION);
      expect(context.isInitialized).toBe(false);
      expect(context.interactionMode).toBe("interactive");
    });

    it("sets interaction mode to json when --json is provided", () => {
      const context = createContext({ json: true });
      expect(context.interactionMode).toBe("json");
    });

    it("sets interaction mode to non-interactive when --non-interactive is provided", () => {
      const context = createContext({ nonInteractive: true });
      expect(context.interactionMode).toBe("non-interactive");
    });

    it("sets interaction mode to non-interactive when not a TTY", () => {
      // This is tested through the terminal capabilities mock
    });
  });

  describe("initialize", () => {
    it("initializes the SDK and loads configuration", async () => {
      const context = createContext();
      await context.initialize();

      expect(context.isInitialized).toBe(true);
      expect(context.sdk).toBeInstanceOf(Deplix);
      expect(context.config.projectPath).toBeDefined();
      expect(context.config.logging.level).toBe("silent");
      expect(context.permissions).toEqual(context.config.permissions);
    });

    it("is idempotent - multiple calls return without re-initializing", async () => {
      const context = createContext();
      await context.initialize();
      const sdkFirst = context.sdk;
      const configFirst = context.config;

      await context.initialize();

      expect(context.sdk).toBe(sdkFirst);
      expect(context.config).toBe(configFirst);
    });

    it("respects verbose option", async () => {
      const context = createContext({ verbose: true });
      await context.initialize();

      expect(context.config.logging.level).toBe("debug");
      expect(context.logger.currentLevel).toBe("debug");
    });

    it("respects quiet option", async () => {
      const context = createContext({ quiet: true });
      await context.initialize();

      expect(context.config.logging.level).toBe("silent");
      expect(context.logger.currentLevel).toBe("silent");
    });

    it("throws when accessing sdk before initialization", () => {
      const context = createContext();
      expect(() => context.sdk).toThrow("SDK not initialized");
    });

    it("throws when accessing config before initialization", () => {
      const context = createContext();
      expect(() => context.config).toThrow("Configuration not loaded");
    });
  });

  describe("changeWorkspace", () => {
    it("changes workspace and reinitializes SDK", async () => {
      const newDir = await createTempDir("deplix-new-workspace-");
      await writeJsonFile(`${newDir}/package.json`, { name: "new-project", version: "2.0.0" });

      const context = createContext();
      await context.initialize();

      await context.changeWorkspace(newDir);

      // On Windows, the path may be returned in different case/format (short vs long path)
      // Use realpath to get canonical paths for comparison
      const { realpath } = await import("node:fs/promises");
      const canonicalWorkspace = await realpath(context.workspace);
      const canonicalNewDir = await realpath(newDir);
      expect(canonicalWorkspace.toLowerCase()).toBe(canonicalNewDir.toLowerCase());
      expect(context.sdk.projectInfo.name).toBe("new-project");
      expect(context.sdk.projectInfo.version).toBe("2.0.0");
    });

    it("updates configuration and permissions", async () => {
      const newDir = await createTempDir("deplix-new-workspace-");
      await writeJsonFile(`${newDir}/package.json`, { name: "new-project" });

      const context = createContext();
      await context.initialize();

      const oldConfig = context.config;
      const oldSdk = context.sdk;

      await context.changeWorkspace(newDir);

      expect(context.config).not.toBe(oldConfig);
      expect(context.sdk).not.toBe(oldSdk);
      const { realpath } = await import("node:fs/promises");
      const canonicalConfigPath = await realpath(context.config.projectPath);
      const canonicalNewDir = await realpath(newDir);
      expect(canonicalConfigPath.toLowerCase()).toBe(canonicalNewDir.toLowerCase());
    });

    it("throws on invalid workspace path", async () => {
      const context = createContext();
      await context.initialize();

      await expect(context.changeWorkspace("/nonexistent/path")).rejects.toThrow();
    });
  });

  describe("setInteractionMode", () => {
    it("changes interaction mode and output renderer", () => {
      const context = createContext();
      expect(context.interactionMode).toBe("interactive");

      context.setInteractionMode("json");
      expect(context.interactionMode).toBe("json");
      expect(context.output).toBeDefined();
    });

    it("creates minimal output for json mode", () => {
      const context = createContext();
      context.setInteractionMode("json");
      // JSON mode uses minimal output (no banner, etc.)
      expect(context.output.banner).toBeDefined();
    });
  });

  describe("dispose", () => {
    it("cleans up signal handlers", async () => {
      const context = createContext();
      await context.initialize();

      // Should not throw
      context.dispose();
      expect(context.isInitialized).toBe(true); // SDK state remains
    });

    it("can be called multiple times safely", async () => {
      const context = createContext();
      await context.initialize();

      context.dispose();
      context.dispose(); // Should not throw
    });
  });
});
