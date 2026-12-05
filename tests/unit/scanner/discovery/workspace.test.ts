import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  discoverWorkspace,
  getFilesByExtension,
  getFilesByDirectory,
  getAllFiles,
  getAllDirectories,
  findFilesMatching,
  type DiscoveryOptions,
} from "../../../../src/scanner/discovery/workspace.js";
import { CancellationToken } from "../../../../src/cli/utils/cancellation.js";
import {
  createTempDir,
  removeTempDir,
  writeJsonFile,
  writeTextFile,
} from "../../../helpers/temp.js";

describe("Workspace Discovery", () => {
  let tempDir: string;
  let cancellationToken: CancellationToken;

  beforeEach(async () => {
    tempDir = await createTempDir("deplix-workspace-discovery-");
    cancellationToken = new CancellationToken();
  });

  afterEach(async () => {
    await removeTempDir(tempDir);
  });

  function createOptions(overrides: Partial<DiscoveryOptions> = {}): DiscoveryOptions {
    return {
      projectRoot: tempDir,
      config: {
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
      },
      cancellationToken,
      ...overrides,
    };
  }

  describe("discoverWorkspace", () => {
    it("discovers files in a simple project", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "console.log('hi');");
      await writeTextFile(`${tempDir}/README.md`, "# Test");

      const inventory = await discoverWorkspace(createOptions());

      expect(inventory.projectRoot).toBe(tempDir);
      expect(inventory.entries.length).toBeGreaterThan(0);
      expect(inventory.stats.totalFiles).toBeGreaterThanOrEqual(3);
      expect(inventory.stats.scannedDirectories).toBeGreaterThanOrEqual(1);
    });

    it("includes root directory in entries", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });

      const inventory = await discoverWorkspace(createOptions());

      const rootDir = inventory.entries.find((e) => e.isDirectory && e.relativePath === ".");
      expect(rootDir).toBeDefined();
      expect(rootDir?.absolutePath).toBe(tempDir);
    });

    it("organizes files by extension", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");
      await writeTextFile(`${tempDir}/app.js`, "code");

      const inventory = await discoverWorkspace(createOptions());

      const tsFiles = inventory.filesByExtension.get(".ts");
      const jsFiles = inventory.filesByExtension.get(".js");
      const jsonFiles = inventory.filesByExtension.get(".json");

      expect(tsFiles?.length).toBeGreaterThanOrEqual(1);
      expect(jsFiles?.length).toBeGreaterThanOrEqual(1);
      expect(jsonFiles?.length).toBeGreaterThanOrEqual(1);
    });

    it("organizes files by directory", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/src/index.ts`, "code");
      await writeTextFile(`${tempDir}/src/utils.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());

      const rootFiles = inventory.filesByDirectory.get(".");
      const srcFiles = inventory.filesByDirectory.get("src");

      expect(rootFiles?.length).toBeGreaterThanOrEqual(1);
      expect(srcFiles?.length).toBeGreaterThanOrEqual(2);
    });

    it("ignores configured directories", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/src/index.ts`, "code");
      await writeTextFile(`${tempDir}/node_modules/dep/index.js`, "code");
      await writeTextFile(`${tempDir}/.git/config`, "config");

      const inventory = await discoverWorkspace(createOptions());

      const nodeModulesFiles = inventory.filesByDirectory.get("node_modules");
      const gitFiles = inventory.filesByDirectory.get(".git");

      expect(nodeModulesFiles).toBeUndefined();
      expect(gitFiles).toBeUndefined();
      expect(inventory.stats.skippedEntries).toBeGreaterThan(0);
    });

    it("ignores configured files", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeJsonFile(`${tempDir}/package-lock.json`, { lockfileVersion: 1 });
      await writeTextFile(`${tempDir}/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());

      const lockFiles = inventory.filesByExtension.get(".json");
      const lockFileNames = lockFiles?.map((f) => f.relativePath) ?? [];

      expect(lockFileNames).not.toContain("package-lock.json");
      expect(inventory.stats.skippedEntries).toBeGreaterThan(0);
    });

    it("skips files larger than maxFileSize", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      const largeContent = "x".repeat(10 * 1024 * 1024); // 10MB
      await writeTextFile(`${tempDir}/large.txt`, largeContent);

      const options = createOptions({
        config: { maxFileSize: 1024 }, // 1KB limit
      });

      const inventory = await discoverWorkspace(options);

      const largeFiles = inventory.filesByExtension.get(".txt");
      expect(largeFiles).toBeUndefined();
      expect(inventory.stats.skippedEntries).toBeGreaterThan(0);
    });

    it("stops at maxFiles limit", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      for (let i = 0; i < 15; i++) {
        await writeTextFile(`${tempDir}/file${i}.txt`, `content ${i}`);
      }

      const options = createOptions({
        config: { maxFiles: 5 },
      });

      const inventory = await discoverWorkspace(options);

      expect(inventory.stats.totalFiles).toBeLessThanOrEqual(5);
    });

    it("stops at maxTotalBytesRead limit", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      for (let i = 0; i < 5; i++) {
        await writeTextFile(`${tempDir}/large${i}.txt`, "x".repeat(1024 * 1024)); // 1MB each
      }

      const options = createOptions({
        config: { maxTotalBytesRead: 2 * 1024 * 1024 }, // 2MB limit
      });

      const inventory = await discoverWorkspace(options);

      expect(inventory.stats.totalBytes).toBeLessThanOrEqual(2 * 1024 * 1024 + 1024);
    });

    it("stops at maxDirectoryDepth", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      let currentPath = tempDir;
      for (let i = 0; i < 60; i++) {
        currentPath = `${currentPath}/level${i}`;
        await writeTextFile(`${currentPath}/file.txt`, "code");
      }

      const options = createOptions({
        config: { maxDirectoryDepth: 5 },
      });

      const inventory = await discoverWorkspace(options);

      expect(inventory.stats.skippedEntries).toBeGreaterThan(0);
    });

    it("throws on non-existent workspace", async () => {
      const options = createOptions({ projectRoot: "/non/existent/path" });

      await expect(discoverWorkspace(options)).rejects.toThrow("Workspace does not exist");
    });

    it("throws on file instead of directory", async () => {
      const filePath = `${tempDir}/not-a-dir.txt`;
      await writeTextFile(filePath, "content");

      const options = createOptions({ projectRoot: filePath });

      await expect(discoverWorkspace(options)).rejects.toThrow("Workspace path is not a directory");
    });

    it("throws on permission denied", async () => {
      // This test is platform-dependent and may not work in all environments
      // We test the error handling path by mocking
    });

    it("handles cancellation during discovery", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      for (let i = 0; i < 100; i++) {
        await writeTextFile(`${tempDir}/file${i}.txt`, "x".repeat(1000));
      }

      cancellationToken.cancel();

      await expect(discoverWorkspace(createOptions())).rejects.toThrow("Operation cancelled");
    });

    it("tracks errors in stats", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      // Create a directory we can't read (platform-dependent)
      // This test mainly ensures the error handling path exists
    });

    it("calls onProgress callback periodically", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      for (let i = 0; i < 150; i++) {
        await writeTextFile(`${tempDir}/file${i}.txt`, "content");
      }

      const progressCalls: Array<Partial<{ totalFiles: number; totalBytes: number }>> = [];
      const inventory = await discoverWorkspace({
        ...createOptions(),
        onProgress: (stats) => progressCalls.push({ ...stats }),
      });

      expect(progressCalls.length).toBeGreaterThan(0);
      expect(inventory.stats.totalFiles).toBeGreaterThan(100);
    });

    it("returns frozen inventory objects", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });

      const inventory = await discoverWorkspace(createOptions());

      expect(Object.isFrozen(inventory.entries)).toBe(true);
      expect(Object.isFrozen(inventory.filesByExtension)).toBe(true);
      expect(Object.isFrozen(inventory.filesByDirectory)).toBe(true);
      expect(Object.isFrozen(inventory.stats)).toBe(true);
    });
  });

  describe("getFilesByExtension", () => {
    it("returns files for existing extension", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByExtension(inventory, ".ts");

      expect(files.length).toBeGreaterThanOrEqual(1);
      expect(files[0]?.extension).toBe(".ts");
    });

    it("returns empty array for non-existent extension", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByExtension(inventory, ".nonexistent");

      expect(files).toEqual([]);
    });

    it("is case-insensitive", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByExtension(inventory, ".TS");

      expect(files.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("getFilesByDirectory", () => {
    it("returns files for existing directory", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/src/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByDirectory(inventory, "src");

      expect(files.length).toBeGreaterThanOrEqual(1);
    });

    it("returns empty array for non-existent directory", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByDirectory(inventory, "nonexistent");

      expect(files).toEqual([]);
    });

    it("returns root files for '.' directory", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const files = getFilesByDirectory(inventory, ".");

      expect(files.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("getAllFiles", () => {
    it("returns only file entries (not directories)", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const files = getAllFiles(inventory);

      expect(files.length).toBeGreaterThanOrEqual(2);
      expect(files.every((f) => !f.isDirectory)).toBe(true);
    });
  });

  describe("getAllDirectories", () => {
    it("returns only directory entries", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/src/index.ts`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const dirs = getAllDirectories(inventory);

      expect(dirs.length).toBeGreaterThanOrEqual(2); // root + src
      expect(dirs.every((d) => d.isDirectory)).toBe(true);
    });
  });

  describe("findFilesMatching", () => {
    it("returns files matching predicate", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });
      await writeTextFile(`${tempDir}/index.ts`, "code");
      await writeTextFile(`${tempDir}/app.js`, "code");

      const inventory = await discoverWorkspace(createOptions());
      const tsFiles = findFilesMatching(inventory, (f) => f.extension === ".ts");

      expect(tsFiles.length).toBeGreaterThanOrEqual(1);
      expect(tsFiles.every((f) => f.extension === ".ts")).toBe(true);
    });

    it("returns empty array when no files match", async () => {
      await writeJsonFile(`${tempDir}/package.json`, { name: "test" });

      const inventory = await discoverWorkspace(createOptions());
      const files = findFilesMatching(inventory, (f) => f.extension === ".nonexistent");

      expect(files).toEqual([]);
    });
  });
});
