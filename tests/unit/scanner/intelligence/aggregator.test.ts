import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  createProjectIdentity,
  toPackageManagerInfo,
  aggregateLanguages,
  determineLanguageRole,
  aggregateFrameworks,
  aggregateRuntimes,
  aggregatePackageManagers,
  aggregateDependencies,
  aggregateProjectDependencies,
  inferTechnologyTags,
  createApplicationIntelligence,
  aggregateApplications,
  inferApplicationType,
  inferBuildOutputDir,
  aggregateEnvironment,
  aggregateContainers,
  aggregateDatabases,
  aggregateInfrastructure,
  aggregateServices,
  aggregateCicd,
  aggregateRelationships,
} from "../../../../src/scanner/intelligence/aggregator.js";
import { confidence } from "../../../../src/scanner/types/index.js";
import type {
  FileInventory,
  ServiceIntelligence,
  InfrastructureIntelligence,
  ContainerIntelligence,
  DatabaseIntelligence,
  ParsedFileCache,
  FileMetadata,
  InventoryEntry,
  InventoryStats,
  LanguageDetection,
  FrameworkDetection,
  RuntimeDetection,
  PackageManagerDetection,
  ApplicationIntelligence,
  DependencyIntelligence,
} from "../../../../src/scanner/types/index.js";
import { createTempDir, removeTempDir } from "../../../helpers/temp.js";

describe("Aggregator", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await createTempDir("deplix-aggregator-");
  });

  afterEach(async () => {
    await removeTempDir(tempDir);
  });

  function createMockInventory(overrides: Partial<FileInventory> = {}): FileInventory {
    const entries: InventoryEntry[] = [
      { relativePath: ".", absolutePath: tempDir, isDirectory: true },
      {
        relativePath: "package.json",
        absolutePath: `${tempDir}/package.json`,
        size: 100,
        extension: ".json",
        isDirectory: false as const,
        modifiedAt: Date.now(),
      },
      {
        relativePath: "src/index.ts",
        absolutePath: `${tempDir}/src/index.ts`,
        size: 200,
        extension: ".ts",
        isDirectory: false as const,
        modifiedAt: Date.now(),
      },
      {
        relativePath: "src/app.js",
        absolutePath: `${tempDir}/src/app.js`,
        size: 150,
        extension: ".js",
        isDirectory: false as const,
        modifiedAt: Date.now(),
      },
      {
        relativePath: "README.md",
        absolutePath: `${tempDir}/README.md`,
        size: 500,
        extension: ".md",
        isDirectory: false as const,
        modifiedAt: Date.now(),
      },
    ];

    const filesByExtension = new Map<string, FileMetadata[]>([
      [
        ".json",
        [
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
      [
        ".ts",
        [
          {
            relativePath: "src/index.ts",
            absolutePath: `${tempDir}/src/index.ts`,
            size: 200,
            extension: ".ts",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
      [
        ".js",
        [
          {
            relativePath: "src/app.js",
            absolutePath: `${tempDir}/src/app.js`,
            size: 150,
            extension: ".js",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
      [
        ".md",
        [
          {
            relativePath: "README.md",
            absolutePath: `${tempDir}/README.md`,
            size: 500,
            extension: ".md",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
    ]);

    const filesByDirectory = new Map<string, FileMetadata[]>([
      [
        ".",
        [
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
      [
        "src",
        [
          {
            relativePath: "src/index.ts",
            absolutePath: `${tempDir}/src/index.ts`,
            size: 200,
            extension: ".ts",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
          {
            relativePath: "src/app.js",
            absolutePath: `${tempDir}/src/app.js`,
            size: 150,
            extension: ".js",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ],
      ],
    ]);

    const stats: InventoryStats = {
      totalFiles: 4,
      totalDirectories: 1,
      totalBytes: 950,
      scannedDirectories: 2,
      skippedEntries: 0,
      errors: 0,
    };

    return {
      projectRoot: tempDir,
      entries: Object.freeze([...entries]),
      filesByExtension: Object.freeze(new Map(filesByExtension)),
      filesByDirectory: Object.freeze(new Map(filesByDirectory)),
      stats: Object.freeze({ ...stats }),
      ...overrides,
    };
  }

  function createMockParsedFiles(overrides: Partial<ParsedFileCache> = {}): ParsedFileCache {
    return {
      json: new Map([
        [
          "package.json",
          {
            name: "test-project",
            version: "1.0.0",
            dependencies: { express: "^4.18.0" },
            devDependencies: { typescript: "^5.0.0" },
          },
        ],
      ]),
      yaml: new Map(),
      toml: new Map(),
      env: new Map(),
      dockerfile: new Map(),
      compose: new Map(),
      ...overrides,
    };
  }

  describe("createProjectIdentity", () => {
    it("creates identity from package.json", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles();

      const identity = createProjectIdentity(inventory, parsedFiles);

      expect(identity.projectRoot).toBe(tempDir);
      expect(identity.name).toBe("test-project");
      expect(identity.version).toBe("1.0.0");
      expect(identity.hasPackageJson).toBe(true);
    });

    it("uses directory name when package.json has no name", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { version: "1.0.0" }]]),
      });

      const identity = createProjectIdentity(inventory, parsedFiles);

      expect(identity.name).toBeDefined();
      expect(identity.name).not.toBe("");
    });

    it("handles missing package.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const identity = createProjectIdentity(inventory, parsedFiles);

      expect(identity.hasPackageJson).toBe(false);
      expect(identity.name).toBeDefined();
    });

    it("handles package.json with empty name", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "", version: "1.0.0" }]]),
      });

      const identity = createProjectIdentity(inventory, parsedFiles);

      expect(identity.name).toBeDefined();
    });
  });

  describe("toPackageManagerInfo", () => {
    it("converts detection to info with all fields", () => {
      const detection: PackageManagerDetection = {
        name: "npm",
        version: "10.0.0",
        lockfilePath: "package-lock.json",
        confidence: confidence(0.9),
        evidence: [],
      };

      const info = toPackageManagerInfo(detection);

      expect(info.name).toBe("npm");
      expect(info.version).toBe("10.0.0");
      expect(info.lockfilePath).toBe("package-lock.json");
      expect(info.confidence).toBe(0.9);
      expect(info.evidence).toEqual([]);
    });

    it("handles detection without optional fields", () => {
      const detection: PackageManagerDetection = {
        name: "yarn",
        confidence: confidence(0.8),
        evidence: [],
      };

      const info = toPackageManagerInfo(detection);

      expect(info.name).toBe("yarn");
      expect(info.version).toBeUndefined();
      expect(info.lockfilePath).toBeUndefined();
    });
  });

  describe("aggregateLanguages", () => {
    it("detects languages from file extensions", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles();

      const languages = aggregateLanguages(inventory, parsedFiles);

      expect(languages.length).toBeGreaterThan(0);
      const tsLang = languages.find((l) => l.language === "typescript");
      const jsLang = languages.find((l) => l.language === "javascript");
      expect(tsLang).toBeDefined();
      expect(jsLang).toBeDefined();
    });

    it("assigns correct roles based on file count", () => {
      const inventory = createMockInventory({
        filesByExtension: Object.freeze(
          new Map([
            [
              ".ts",
              Array(10)
                .fill(null)
                .map((_, i) => ({
                  relativePath: `src/file${i}.ts`,
                  absolutePath: `${tempDir}/src/file${i}.ts`,
                  size: 100,
                  extension: ".ts",
                  isDirectory: false as const,
                  modifiedAt: Date.now(),
                })),
            ],
            [
              ".js",
              [
                {
                  relativePath: "src/app.js",
                  absolutePath: `${tempDir}/src/app.js`,
                  size: 100,
                  extension: ".js",
                  isDirectory: false as const,
                  modifiedAt: Date.now(),
                },
              ],
            ],
          ]),
        ),
      });
      const parsedFiles = createMockParsedFiles();

      const languages = aggregateLanguages(inventory, parsedFiles);

      const tsLang = languages.find((l) => l.language === "typescript");
      expect(tsLang?.role).toBe("primary");
    });

    it("includes evidence for each language", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles();

      const languages = aggregateLanguages(inventory, parsedFiles);

      const tsLang = languages.find((l) => l.language === "typescript");
      expect(tsLang?.evidence.length).toBeGreaterThan(0);
    });

    it("sorts by file count descending", () => {
      const inventory = createMockInventory({
        filesByExtension: Object.freeze(
          new Map([
            [
              ".ts",
              Array(5)
                .fill(null)
                .map((_, i) => ({
                  relativePath: `src/file${i}.ts`,
                  absolutePath: `${tempDir}/src/file${i}.ts`,
                  size: 100,
                  extension: ".ts",
                  isDirectory: false as const,
                  modifiedAt: Date.now(),
                })),
            ],
            [
              ".js",
              Array(10)
                .fill(null)
                .map((_, i) => ({
                  relativePath: `src/file${i}.js`,
                  absolutePath: `${tempDir}/src/file${i}.js`,
                  size: 100,
                  extension: ".js",
                  isDirectory: false as const,
                  modifiedAt: Date.now(),
                })),
            ],
          ]),
        ),
      });
      const parsedFiles = createMockParsedFiles();

      const languages = aggregateLanguages(inventory, parsedFiles);

      expect(languages[0]?.language).toBe("javascript");
      expect(languages[1]?.language).toBe("typescript");
    });
  });

  describe("determineLanguageRole", () => {
    it("returns primary for dominant language", () => {
      expect(determineLanguageRole("typescript", 60, 100)).toBe("primary");
    });

    it("returns configuration for config languages", () => {
      expect(determineLanguageRole("json", 10, 100)).toBe("configuration");
      expect(determineLanguageRole("yaml", 10, 100)).toBe("configuration");
      expect(determineLanguageRole("toml", 10, 100)).toBe("configuration");
      expect(determineLanguageRole("dockerfile", 10, 100)).toBe("configuration");
    });

    it("returns secondary for other languages", () => {
      expect(determineLanguageRole("python", 10, 100)).toBe("secondary");
      expect(determineLanguageRole("rust", 10, 100)).toBe("secondary");
    });
  });

  describe("aggregateFrameworks", () => {
    it("detects Next.js from dependencies and config", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
          {
            relativePath: "next.config.js",
            absolutePath: `${tempDir}/next.config.js`,
            size: 100,
            extension: ".js",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          ["package.json", { name: "test", dependencies: { next: "^14.0.0", react: "^18.0.0" } }],
        ]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const nextjs = frameworks.find((f) => f.framework === "nextjs");
      expect(nextjs).toBeDefined();
      expect(nextjs?.category).toBe("fullstack");
      expect(nextjs?.confidence).toBeGreaterThan(0.5);
    });

    it("detects React from dependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          [
            "package.json",
            { name: "test", dependencies: { react: "^18.0.0", "react-dom": "^18.0.0" } },
          ],
        ]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const react = frameworks.find((f) => f.framework === "react");
      expect(react).toBeDefined();
      expect(react?.category).toBe("frontend");
    });

    it("detects Express from dependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", dependencies: { express: "^4.18.0" } }]]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const express = frameworks.find((f) => f.framework === "express");
      expect(express).toBeDefined();
      expect(express?.category).toBe("backend");
    });

    it("detects CLI frameworks", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", dependencies: { commander: "^11.0.0" } }]]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const commander = frameworks.find((f) => f.framework === "commander");
      expect(commander).toBeDefined();
      expect(commander?.category).toBe("cli");
    });

    it("returns empty array when no package.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      expect(frameworks).toEqual([]);
    });

    it("includes evidence for detected frameworks", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", dependencies: { express: "^4.18.0" } }]]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const express = frameworks.find((f) => f.framework === "express");
      expect(express?.evidence.length).toBeGreaterThan(0);
    });

    it("includes version when dependency found", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", dependencies: { express: "^4.18.0" } }]]),
      });

      const frameworks = aggregateFrameworks(inventory, parsedFiles);

      const express = frameworks.find((f) => f.framework === "express");
      expect(express?.version).toBe("^4.18.0");
    });
  });

  describe("aggregateRuntimes", () => {
    it("detects Node.js from engines field", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", engines: { node: ">=18.0.0" } }]]),
      });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const node = runtimes.find((r) => r.runtime === "node");
      expect(node).toBeDefined();
      expect(node?.version).toBe(">=18.0.0");
      expect(node?.confidence).toBeGreaterThan(0.5);
    });

    it("detects Node.js from .nvmrc", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
          {
            relativePath: ".nvmrc",
            absolutePath: `${tempDir}/.nvmrc`,
            size: 10,
            extension: "",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test" }]]),
      });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const node = runtimes.find((r) => r.runtime === "node");
      expect(node).toBeDefined();
      expect(node?.declaredIn).toContain("nvmrc");
    });

    it("detects Bun from engines field", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", engines: { bun: ">=1.0.0" } }]]),
      });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const bun = runtimes.find((r) => r.runtime === "bun");
      expect(bun).toBeDefined();
      expect(bun?.version).toBe(">=1.0.0");
    });

    it("detects Python from .python-version", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: ".python-version",
            absolutePath: `${tempDir}/.python-version`,
            size: 10,
            extension: "",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const python = runtimes.find((r) => r.runtime === "python");
      expect(python).toBeDefined();
    });

    it("detects Go from go.mod", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "go.mod",
            absolutePath: `${tempDir}/go.mod`,
            size: 100,
            extension: ".mod",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const go = runtimes.find((r) => r.runtime === "go");
      expect(go).toBeDefined();
    });

    it("detects Rust from Cargo.toml", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "Cargo.toml",
            absolutePath: `${tempDir}/Cargo.toml`,
            size: 100,
            extension: ".toml",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const rust = runtimes.find((r) => r.runtime === "rust");
      expect(rust).toBeDefined();
    });

    it("detects Java from pom.xml or build.gradle", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "pom.xml",
            absolutePath: `${tempDir}/pom.xml`,
            size: 100,
            extension: ".xml",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      const java = runtimes.find((r) => r.runtime === "java");
      expect(java).toBeDefined();
    });

    it("returns empty array when no runtime detected", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const runtimes = aggregateRuntimes(inventory, parsedFiles);

      expect(runtimes).toEqual([]);
    });
  });

  describe("aggregatePackageManagers", () => {
    it("detects pnpm from pnpm-lock.yaml", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "pnpm-lock.yaml",
            absolutePath: `${tempDir}/pnpm-lock.yaml`,
            size: 100,
            extension: ".yaml",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const pnpm = pms.find((p) => p.name === "pnpm");
      expect(pnpm).toBeDefined();
      expect(pnpm?.confidence).toBeGreaterThan(0.5);
    });

    it("detects yarn from yarn.lock", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "yarn.lock",
            absolutePath: `${tempDir}/yarn.lock`,
            size: 100,
            extension: ".lock",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const yarn = pms.find((p) => p.name === "yarn");
      expect(yarn).toBeDefined();
    });

    it("detects bun from bun.lockb", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "bun.lockb",
            absolutePath: `${tempDir}/bun.lockb`,
            size: 100,
            extension: ".lockb",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const bun = pms.find((p) => p.name === "bun");
      expect(bun).toBeDefined();
    });

    it("detects npm from package-lock.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "package-lock.json",
            absolutePath: `${tempDir}/package-lock.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const npm = pms.find((p) => p.name === "npm");
      expect(npm).toBeDefined();
      expect(npm?.confidence).toBeLessThan(1); // MEDIUM confidence
    });

    it("defaults to npm when only package.json exists", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test" }]]),
      });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const npm = pms.find((p) => p.name === "npm");
      expect(npm).toBeDefined();
      expect(npm?.confidence).toBeLessThan(0.5); // LOW confidence
    });

    it("returns unknown when no package manager detected", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const unknown = pms.find((p) => p.name === "unknown");
      expect(unknown).toBeDefined();
    });

    it("detects packageManager field in package.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "pnpm-lock.yaml",
            absolutePath: `${tempDir}/pnpm-lock.yaml`,
            size: 100,
            extension: ".yaml",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", packageManager: "pnpm@9.0.0" }]]),
      });

      const pms = aggregatePackageManagers(inventory, parsedFiles);

      const pnpm = pms.find((p) => p.name === "pnpm");
      expect(pnpm?.version).toBe("9.0.0");
    });
  });

  describe("aggregateDependencies", () => {
    it("aggregates production dependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          [
            "package.json",
            { name: "test", dependencies: { express: "^4.18.0", lodash: "^4.17.0" } },
          ],
        ]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles);

      const express = deps.find((d) => d.name === "express");
      const lodash = deps.find((d) => d.name === "lodash");
      expect(express?.category).toBe("production");
      expect(lodash?.category).toBe("production");
    });

    it("aggregates devDependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          [
            "package.json",
            { name: "test", devDependencies: { typescript: "^5.0.0", jest: "^29.0.0" } },
          ],
        ]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles);

      const ts = deps.find((d) => d.name === "typescript");
      const jest = deps.find((d) => d.name === "jest");
      expect(ts?.category).toBe("development");
      expect(jest?.category).toBe("development");
    });

    it("aggregates peerDependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", peerDependencies: { react: "^18.0.0" } }]]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles);

      const react = deps.find((d) => d.name === "react");
      expect(react?.category).toBe("peer");
    });

    it("aggregates optionalDependencies", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          ["package.json", { name: "test", optionalDependencies: { fsevents: "^2.3.0" } }],
        ]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles);

      const fsevents = deps.find((d) => d.name === "fsevents");
      expect(fsevents?.category).toBe("optional");
    });

    it("includes technology tags", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          [
            "package.json",
            { name: "test", dependencies: { express: "^4.18.0", react: "^18.0.0" } },
          ],
        ]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles);

      const express = deps.find((d) => d.name === "express");
      const react = deps.find((d) => d.name === "react");
      expect(express?.technologyTags).toContain("express");
      expect(react?.technologyTags).toContain("react");
    });

    it("includes owningApplication when provided", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([["package.json", { name: "test", dependencies: { express: "^4.18.0" } }]]),
      });

      const deps = aggregateDependencies(inventory, parsedFiles, { owningApplication: "backend" });

      const express = deps.find((d) => d.name === "express");
      expect(express?.owningApplication).toBe("backend");
    });

    it("returns empty array when no package.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });

      const deps = aggregateDependencies(inventory, parsedFiles);

      expect(deps).toEqual([]);
    });
  });

  describe("aggregateProjectDependencies", () => {
    it("aggregates dependencies from multiple applications", () => {
      const apps: ApplicationIntelligence[] = [
        {
          id: "app1",
          name: "frontend",
          type: "frontend",
          relativePath: "apps/frontend",
          languages: [],
          frameworks: [],
          declaredPorts: [],
          environmentVariables: [],
          dependencies: [
            {
              name: "react",
              declaredVersion: "^18.0.0",
              category: "production",
              manifestPath: "package.json",
              technologyTags: ["react"],
              evidence: [],
              isUsed: true,
            },
            {
              name: "typescript",
              declaredVersion: "^5.0.0",
              category: "development",
              manifestPath: "package.json",
              technologyTags: ["typescript"],
              evidence: [],
              isUsed: true,
            },
          ],
          evidence: [],
          confidence: confidence(0.8),
        },
        {
          id: "app2",
          name: "backend",
          type: "backend",
          relativePath: "apps/backend",
          languages: [],
          frameworks: [],
          declaredPorts: [],
          environmentVariables: [],
          dependencies: [
            {
              name: "express",
              declaredVersion: "^4.18.0",
              category: "production",
              manifestPath: "package.json",
              technologyTags: ["express"],
              evidence: [],
              isUsed: true,
            },
            {
              name: "typescript",
              declaredVersion: "^5.0.0",
              category: "development",
              manifestPath: "package.json",
              technologyTags: ["typescript"],
              evidence: [],
              isUsed: true,
            },
          ],
          evidence: [],
          confidence: confidence(0.8),
        },
      ];

      const deps = aggregateProjectDependencies(apps);

      expect(deps.length).toBe(4);
      const names = deps.map((d) => d.name).sort();
      expect(names).toEqual(["express", "react", "typescript", "typescript"]);
    });

    it("returns empty array for empty applications", () => {
      const deps = aggregateProjectDependencies([]);
      expect(deps).toEqual([]);
    });
  });

  describe("inferTechnologyTags", () => {
    it("infers tags from package names", () => {
      expect(inferTechnologyTags("@types/node")).toContain("types");
      expect(inferTechnologyTags("react")).toContain("react");
      expect(inferTechnologyTags("vue")).toContain("vue");
      expect(inferTechnologyTags("next")).toContain("nextjs");
      expect(inferTechnologyTags("express")).toContain("express");
      expect(inferTechnologyTags("typescript")).toContain("typescript");
      expect(inferTechnologyTags("eslint")).toContain("linting");
      expect(inferTechnologyTags("prettier")).toContain("formatting");
      expect(inferTechnologyTags("jest")).toContain("testing");
      expect(inferTechnologyTags("prisma")).toContain("orm");
      expect(inferTechnologyTags("redis")).toContain("redis");
      expect(inferTechnologyTags("pg")).toContain("postgresql");
      expect(inferTechnologyTags("mongodb")).toContain("mongodb");
    });

    it("returns empty array for unknown packages", () => {
      expect(inferTechnologyTags("unknown-package")).toEqual([]);
    });
  });

  describe("createApplicationIntelligence", () => {
    it("creates application with all required fields", () => {
      const app = createApplicationIntelligence(
        "test-app",
        "Test App",
        "frontend",
        "apps/frontend",
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        [],
        [],
        [],
        [],
        confidence(0.8),
        undefined,
      );

      expect(app.id).toBe("test-app");
      expect(app.name).toBe("Test App");
      expect(app.type).toBe("frontend");
      expect(app.relativePath).toBe("apps/frontend");
      expect(app.confidence).toBe(0.8);
    });

    it("includes optional fields when provided", () => {
      const app = createApplicationIntelligence(
        "test-app",
        "Test App",
        "backend",
        "apps/backend",
        [],
        [],
        { name: "npm", confidence: confidence(0.9), evidence: [] },
        "npm run build",
        "npm start",
        "npm run dev",
        "dist",
        [3000],
        [],
        [],
        [],
        confidence(0.9),
        {
          runtime: "node",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          declaredIn: [],
        },
      );

      expect(app.packageManager).toBeDefined();
      expect(app.buildCommand).toBe("npm run build");
      expect(app.startCommand).toBe("npm start");
      expect(app.devCommand).toBe("npm run dev");
      expect(app.buildOutputDirectory).toBe("dist");
      expect(app.declaredPorts).toEqual([3000]);
      expect(app.runtime).toBeDefined();
    });
  });

  describe("aggregateApplications", () => {
    it("creates root application from package.json", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        json: new Map([
          [
            "package.json",
            {
              name: "test-project",
              version: "1.0.0",
              scripts: { build: "tsc", start: "node dist/index.js" },
            },
          ],
        ]),
      });
      const languages: LanguageDetection[] = [];
      const frameworks: FrameworkDetection[] = [];
      const runtimes: RuntimeDetection[] = [];
      const packageManagers: PackageManagerDetection[] = [];
      const dependencies: DependencyIntelligence[] = [];

      const apps = aggregateApplications(
        inventory,
        parsedFiles,
        languages,
        frameworks,
        runtimes,
        packageManagers,
        dependencies,
      );

      expect(apps.length).toBe(1);
      expect(apps[0]?.id).toBe("root");
      expect(apps[0]?.name).toBe("test-project");
      expect(apps[0]?.buildCommand).toBe("tsc");
      expect(apps[0]?.startCommand).toBe("node dist/index.js");
    });

    it("creates unknown application when no package.json", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([{ relativePath: ".", absolutePath: tempDir, isDirectory: true }]),
      });
      const parsedFiles = createMockParsedFiles({ json: new Map() });
      const languages: LanguageDetection[] = [];
      const frameworks: FrameworkDetection[] = [];
      const runtimes: RuntimeDetection[] = [];
      const packageManagers: PackageManagerDetection[] = [];
      const dependencies: DependencyIntelligence[] = [];

      const apps = aggregateApplications(
        inventory,
        parsedFiles,
        languages,
        frameworks,
        runtimes,
        packageManagers,
        dependencies,
      );

      expect(apps.length).toBe(1);
      expect(apps[0]?.type).toBe("unknown");
      expect(apps[0]?.name).toBe("root");
    });
  });

  describe("inferApplicationType", () => {
    it("returns fullstack for Next.js with API routes", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
          {
            relativePath: "pages/api/hello.ts",
            absolutePath: `${tempDir}/pages/api/hello.ts`,
            size: 100,
            extension: ".ts",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const frameworks: FrameworkDetection[] = [
        {
          framework: "nextjs",
          category: "fullstack",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      const packageJson = { name: "test", dependencies: { next: "^14.0.0", react: "^18.0.0" } };
      const scripts = { dev: "next dev", build: "next build" };

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("fullstack");
    });

    it("returns frontend for Next.js without API routes", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "package.json",
            absolutePath: `${tempDir}/package.json`,
            size: 100,
            extension: ".json",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
          {
            relativePath: "pages/index.tsx",
            absolutePath: `${tempDir}/pages/index.tsx`,
            size: 100,
            extension: ".tsx",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const frameworks: FrameworkDetection[] = [
        {
          framework: "nextjs",
          category: "fullstack",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      const packageJson = { name: "test", dependencies: { next: "^14.0.0", react: "^18.0.0" } };
      const scripts = { dev: "next dev", build: "next build" };

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("frontend");
    });

    it("returns fullstack for Nuxt with server routes", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "server/api/hello.ts",
            absolutePath: `${tempDir}/server/api/hello.ts`,
            size: 100,
            extension: ".ts",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const frameworks: FrameworkDetection[] = [
        {
          framework: "nuxt",
          category: "fullstack",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      const packageJson = { name: "test", dependencies: { nuxt: "^3.0.0" } };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("fullstack");
    });

    it("returns frontend for React", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [
        {
          framework: "react",
          category: "frontend",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      const packageJson = {
        name: "test",
        dependencies: { react: "^18.0.0", "react-dom": "^18.0.0" },
      };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("frontend");
    });

    it("returns backend for Express", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [
        {
          framework: "express",
          category: "backend",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      const packageJson = { name: "test", dependencies: { express: "^4.18.0" } };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("backend");
    });

    it("returns cli for packages with bin field", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", bin: { cli: "./dist/cli.js" } };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("cli");
    });

    it("returns cli for packages with CLI framework dependencies", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", dependencies: { commander: "^11.0.0" } };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("cli");
    });

    it("returns worker for packages with worker dependencies", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", dependencies: { bullmq: "^5.0.0" } };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("worker");
    });

    it("returns workspace-coordinator for private packages with workspaces", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", private: true, workspaces: ["packages/*"] };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("workspace-coordinator");
    });

    it("returns library for packages with exports and build script", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = {
        name: "test",
        exports: "./dist/index.js",
        types: "./dist/index.d.ts",
        scripts: { build: "tsc" },
      };
      const scripts = { build: "tsc" };

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("library");
    });

    it("returns infrastructure-only for Docker-only projects", () => {
      const inventory = createMockInventory({
        entries: Object.freeze([
          { relativePath: ".", absolutePath: tempDir, isDirectory: true },
          {
            relativePath: "Dockerfile",
            absolutePath: `${tempDir}/Dockerfile`,
            size: 100,
            extension: "",
            isDirectory: false as const,
            modifiedAt: Date.now(),
          },
        ]),
      });
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test" };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("infrastructure-only");
    });

    it("returns sdk for packages with exports and types but no build", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", exports: "./index.js", types: "./index.d.ts" };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("sdk");
    });

    it("returns library for build-only scripts", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", scripts: { build: "tsc" } };
      const scripts = { build: "tsc" };

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("library");
    });

    it("returns cli for start-only scripts", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test", scripts: { start: "node index.js" } };
      const scripts = { start: "node index.js" };

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("cli");
    });

    it("returns unknown for unrecognized projects", () => {
      const inventory = createMockInventory();
      const frameworks: FrameworkDetection[] = [];
      const packageJson = { name: "test" };
      const scripts = {};

      const type = inferApplicationType(packageJson, frameworks, scripts, inventory);

      expect(type).toBe("unknown");
    });
  });

  describe("inferBuildOutputDir", () => {
    it("returns .next for Next.js", () => {
      const frameworks: FrameworkDetection[] = [
        {
          framework: "nextjs",
          category: "fullstack",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      expect(inferBuildOutputDir(frameworks, {})).toBe(".next");
    });

    it("returns .output for Nuxt", () => {
      const frameworks: FrameworkDetection[] = [
        {
          framework: "nuxt",
          category: "fullstack",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      expect(inferBuildOutputDir(frameworks, {})).toBe(".output");
    });

    it("returns dist for Vite/React/Vue/Svelte/Angular", () => {
      const frameworks: FrameworkDetection[] = [
        {
          framework: "vite",
          category: "build-tool",
          confidence: confidence(0.9),
          evidence: [],
          configurationFiles: [],
          entryPoints: [],
        },
      ];
      expect(inferBuildOutputDir(frameworks, {})).toBe("dist");
    });

    it("returns dist when build script contains dist", () => {
      const frameworks: FrameworkDetection[] = [];
      expect(inferBuildOutputDir(frameworks, { build: "tsc -outDir dist" })).toBe("dist");
    });

    it("returns build when build script contains build", () => {
      const frameworks: FrameworkDetection[] = [];
      expect(inferBuildOutputDir(frameworks, { build: "tsc -outDir build" })).toBe("build");
    });

    it("returns undefined when no match", () => {
      const frameworks: FrameworkDetection[] = [];
      expect(inferBuildOutputDir(frameworks, {})).toBeUndefined();
    });
  });

  describe("aggregateEnvironment", () => {
    it("returns not-inspected when no env files", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({ env: new Map() });

      const env = aggregateEnvironment(inventory, parsedFiles);

      expect(env.declarationDiscoveryStatus).toBe("not-inspected");
      expect(env.referencedVariables).toEqual([]);
      expect(env.declaredVariables).toEqual([]);
    });

    it("returns partial when env files exist but no declarations", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        env: new Map([["config.env", { variables: [], declarations: [], parseErrors: [] }]]),
      });

      const env = aggregateEnvironment(inventory, parsedFiles);

      expect(env.declarationDiscoveryStatus).toBe("partial");
    });

    it("returns complete when env files have declarations", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        env: new Map([
          [
            "config.env",
            {
              variables: [{ name: "FOO", hasValue: true, isExport: false, line: 1 }],
              parseErrors: [],
              declarations: [{ name: "FOO", hasDefault: true, line: 1 }],
            },
          ],
        ]),
      });

      const env = aggregateEnvironment(inventory, parsedFiles);

      expect(env.declarationDiscoveryStatus).toBe("complete");
      expect(env.declaredVariables.length).toBeGreaterThan(0);
    });

    it("categorizes env files correctly", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({
        env: new Map([
          [".env.example", { variables: [], declarations: [], parseErrors: [] }],
          [".env.local", { variables: [], declarations: [], parseErrors: [] }],
          [".env.production", { variables: [], declarations: [], parseErrors: [] }],
          [".env.development", { variables: [], declarations: [], parseErrors: [] }],
        ]),
      });

      const env = aggregateEnvironment(inventory, parsedFiles);

      const categories = env.environmentFiles.map((f) => f.category).sort();
      expect(categories).toEqual(["development", "example", "local", "production"]);
    });
  });

  describe("aggregateContainers", () => {
    it("returns empty array when no dockerfiles", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({ dockerfile: new Map() });

      const containers = aggregateContainers(inventory, parsedFiles);

      expect(containers).toEqual([]);
    });
  });

  describe("aggregateDatabases", () => {
    it("returns empty array when no databases detected", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({ compose: new Map() });
      const dependencies: DependencyIntelligence[] = [];

      const databases = aggregateDatabases(inventory, parsedFiles, dependencies);

      expect(databases).toEqual([]);
    });
  });

  describe("aggregateInfrastructure", () => {
    it("returns empty array when no infrastructure detected", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({});

      const infra = aggregateInfrastructure(inventory, parsedFiles);

      expect(infra).toEqual([]);
    });
  });

  describe("aggregateServices", () => {
    it("returns empty array when no services", () => {
      const applications: ApplicationIntelligence[] = [];
      const databases: DatabaseIntelligence[] = [];
      const containers: ContainerIntelligence[] = [];
      const infrastructure: InfrastructureIntelligence[] = [];

      const services = aggregateServices(applications, databases, containers, infrastructure);

      expect(services).toEqual([]);
    });
  });

  describe("aggregateCicd", () => {
    it("returns empty array when no CI/CD", () => {
      const inventory = createMockInventory();
      const parsedFiles = createMockParsedFiles({});

      const cicd = aggregateCicd(inventory, parsedFiles);

      expect(cicd).toEqual([]);
    });
  });

  describe("aggregateRelationships", () => {
    it("returns empty array when no relationships", () => {
      const services: ServiceIntelligence[] = [];
      const containers: ContainerIntelligence[] = [];
      const relationships = aggregateRelationships(services, containers);

      expect(relationships).toEqual([]);
    });
  });
});
