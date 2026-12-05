import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  ScannerContext,
  createScannerContext,
  type ScannerContextOptions,
} from "../../../src/scanner/context.js";
import { CancellationToken } from "../../../src/cli/utils/cancellation.js";
import type { ScannerConfig } from "../../../src/scanner/types/index.js";
import { createTempDir, removeTempDir, writeJsonFile, writeTextFile } from "../../helpers/temp.js";

describe("ScannerContext", () => {
  let tempDir: string;
  let cancellationToken: CancellationToken;

  beforeEach(async () => {
    tempDir = await createTempDir("deplix-scanner-context-");
    cancellationToken = new CancellationToken();

    await writeJsonFile(`${tempDir}/package.json`, {
      name: "test-project",
      version: "1.0.0",
      dependencies: { express: "^4.18.0" },
      devDependencies: { typescript: "^5.0.0" },
    });

    await writeTextFile(`${tempDir}/index.ts`, "console.log('hello');");
    await writeTextFile(`${tempDir}/app.js`, "const x = 1;");
  });

  afterEach(async () => {
    await removeTempDir(tempDir);
  });

  function createOptions(overrides: Partial<ScannerContextOptions> = {}): ScannerContextOptions {
    const config: ScannerConfig = {
      maxFileSize: 5 * 1024 * 1024,
      maxFiles: 10000,
      maxDirectoryDepth: 50,
      maxTotalBytesRead: 10 * 1024 * 1024,
      maxConcurrency: 16,
      scanTimeoutMs: 120_000,
      ignoredDirectories: ["node_modules", ".git", "dist", "build"],
      ignoredFiles: ["package-lock.json", "yarn.lock"],
      enableEnvironmentDiscovery: true,
      environmentDiscoveryPolicy: "safe",
      ...overrides.config,
    };

    return {
      projectRoot: tempDir,
      config,
      cancellationToken,
      enabledDetectors: [],
      disabledDetectors: [],
      ...overrides,
    };
  }

  describe("constructor", () => {
    it("initializes with provided options", () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      expect(context.projectRoot).toBe(tempDir);
      expect(context.config).toEqual(options.config);
      expect(context.cancellationToken).toBe(cancellationToken);
      expect(context.enabledDetectors).toEqual([]);
      expect(context.disabledDetectors).toEqual([]);
    });

    it("uses empty arrays when enabled/disabled detectors not provided", () => {
      const options = createOptions();
      delete options.enabledDetectors;
      delete options.disabledDetectors;

      const context = new ScannerContext(options);

      expect(context.enabledDetectors).toEqual([]);
      expect(context.disabledDetectors).toEqual([]);
    });
  });

  describe("initialize", () => {
    it("performs initialization and discovers workspace", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      expect(context.isInitialized()).toBe(true);
      expect(context.fileInventory).toBeDefined();
      expect(context.fileInventory.projectRoot).toBe(tempDir);
      expect(context.fileInventory.entries.length).toBeGreaterThan(0);
      expect(context.parsedFiles).toBeDefined();
    });

    it("is idempotent - multiple calls return same result", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      const firstPromise = context.initialize();
      const secondPromise = context.initialize();

      await expect(firstPromise).resolves.toBeUndefined();
      await expect(secondPromise).resolves.toBeUndefined();
      expect(context.isInitialized()).toBe(true);
    });

    it("throws on cancellation during initialization", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      cancellationToken.cancel();

      await expect(context.initialize()).rejects.toThrow("Operation cancelled");
    });

    it("enables specified detectors", async () => {
      const options = createOptions({
        enabledDetectors: ["test-detector"],
      });
      const context = new ScannerContext(options);

      await context.initialize();

      // Should not throw and should complete initialization
      expect(context.isInitialized()).toBe(true);
    });

    it("disables specified detectors", async () => {
      const options = createOptions({
        disabledDetectors: ["built-in-detector"],
      });
      const context = new ScannerContext(options);

      await context.initialize();

      expect(context.isInitialized()).toBe(true);
    });
  });

  describe("fileInventory getter", () => {
    it("throws when accessed before initialization", () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      expect(() => context.fileInventory).toThrow("ScannerContext not initialized");
    });

    it("returns file inventory after initialization", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      const inventory = context.fileInventory;
      expect(inventory.projectRoot).toBe(tempDir);
      expect(inventory.entries.length).toBeGreaterThan(0);
      expect(inventory.stats.totalFiles).toBeGreaterThan(0);
    });
  });

  describe("parsedFiles getter", () => {
    it("throws when accessed before initialization", () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      expect(() => context.parsedFiles).toThrow("ScannerContext not initialized");
    });

    it("returns parsed files cache after initialization", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      const parsed = context.parsedFiles;
      expect(parsed.json).toBeDefined();
      expect(parsed.yaml).toBeDefined();
      expect(parsed.toml).toBeDefined();
      expect(parsed.env).toBeDefined();
      expect(parsed.dockerfile).toBeDefined();
      expect(parsed.compose).toBeDefined();
    });
  });

  describe("createDetectorContext", () => {
    it("creates detector context with all required fields", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      const detectorContext = context.createDetectorContext();

      expect(detectorContext.projectRoot).toBe(tempDir);
      expect(detectorContext.fileInventory).toBe(context.fileInventory);
      expect(detectorContext.parsedFiles).toBe(context.parsedFiles);
      expect(detectorContext.cancellationToken).toBe(cancellationToken);
      expect(detectorContext.config).toBe(context.config);
    });

    it("throws when called before initialization", () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      expect(() => context.createDetectorContext()).toThrow("ScannerContext not initialized");
    });
  });

  describe("getApplicableDetectors", () => {
    it("returns applicable detectors from registry", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      const detectors = context.getApplicableDetectors();

      expect(Array.isArray(detectors)).toBe(true);
    });
  });

  describe("isInitialized", () => {
    it("returns false before initialization", () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      expect(context.isInitialized()).toBe(false);
    });

    it("returns true after initialization", async () => {
      const options = createOptions();
      const context = new ScannerContext(options);

      await context.initialize();

      expect(context.isInitialized()).toBe(true);
    });
  });
});

describe("createScannerContext", () => {
  let tempDir: string;
  let cancellationToken: CancellationToken;

  beforeEach(async () => {
    tempDir = await createTempDir("deplix-create-context-");
    cancellationToken = new CancellationToken();

    await writeJsonFile(`${tempDir}/package.json`, {
      name: "test-project",
      version: "1.0.0",
    });
  });

  afterEach(async () => {
    await removeTempDir(tempDir);
  });

  it("creates and initializes ScannerContext in one call", async () => {
    const config: ScannerConfig = {
      maxFileSize: 5 * 1024 * 1024,
      maxFiles: 10000,
      maxDirectoryDepth: 50,
      maxTotalBytesRead: 10 * 1024 * 1024,
      maxConcurrency: 16,
      scanTimeoutMs: 120_000,
      ignoredDirectories: ["node_modules", ".git"],
      ignoredFiles: ["package-lock.json"],
      enableEnvironmentDiscovery: true,
      environmentDiscoveryPolicy: "safe",
    };

    const context = await createScannerContext({
      projectRoot: tempDir,
      config,
      cancellationToken,
    });

    expect(context).toBeInstanceOf(ScannerContext);
    expect(context.isInitialized()).toBe(true);
    expect(context.fileInventory).toBeDefined();
    expect(context.parsedFiles).toBeDefined();
  });

  it("propagates cancellation during creation", async () => {
    const config: ScannerConfig = {
      maxFileSize: 5 * 1024 * 1024,
      maxFiles: 10000,
      maxDirectoryDepth: 50,
      maxTotalBytesRead: 10 * 1024 * 1024,
      maxConcurrency: 16,
      scanTimeoutMs: 120_000,
      ignoredDirectories: ["node_modules", ".git"],
      ignoredFiles: ["package-lock.json"],
      enableEnvironmentDiscovery: true,
      environmentDiscoveryPolicy: "safe",
    };

    cancellationToken.cancel();

    await expect(
      createScannerContext({
        projectRoot: tempDir,
        config,
        cancellationToken,
      }),
    ).rejects.toThrow("Operation cancelled");
  });
});
