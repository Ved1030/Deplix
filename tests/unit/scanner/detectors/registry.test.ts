import { CancellationToken } from "../../../../src/cli/utils/cancellation.js";
import { describe, expect, it, beforeEach } from "vitest";
import {
  DetectorRegistry,
  globalDetectorRegistry,
  AbstractDetector,
} from "../../../../src/scanner/detectors/registry.js";
import type {
  DetectorIdentity,
  DetectorApplicability,
  DetectorContext,
  DetectorResult,
  FileInventory,
  FileMetadata,
  ParsedFileCache,
  ScannerWarning,
  DetectorError,
} from "../../../../src/scanner/types/index.js";

function createMockDetector(overrides: Partial<DetectorIdentity> = {}): DetectorIdentity {
  return {
    id: "test-detector",
    name: "Test Detector",
    category: "language",
    version: "1.0.0",
    ...overrides,
  };
}

function createMockApplicability(
  overrides: Partial<DetectorApplicability> = {},
): DetectorApplicability {
  return {
    requiredFiles: [],
    requiredPaths: [],
    requiredExtensions: [],
    requiredDependencies: [],
    requiredManifests: [],
    ...overrides,
  };
}

function createMockFileEntry(relativePath: string): FileMetadata {
  return {
    relativePath,
    absolutePath: `/test/${relativePath}`,
    isDirectory: false,
    extension: path.extname(relativePath),
    size: 100,
    modifiedAt: Date.now(),
  };
}

function createMockFileInventory(entries: FileMetadata[] = []): FileInventory {
  const filesByExtension = new Map<string, FileMetadata[]>();
  for (const entry of entries) {
    const ext = entry.extension;
    if (!filesByExtension.has(ext)) {
      filesByExtension.set(ext, []);
    }
    filesByExtension.get(ext)!.push(entry);
  }

  return {
    projectRoot: "/test",
    entries,
    filesByExtension,
    filesByDirectory: new Map(),
    stats: {
      totalFiles: entries.length,
      totalDirectories: 0,
      errors: 0,
      totalBytes: entries.reduce((sum, e) => sum + e.size, 0),
      scannedDirectories: 0,
      skippedEntries: 0,
    },
  };
}

function createMockParsedCache(): ParsedFileCache {
  return {
    json: new Map(),
    yaml: new Map(),
    toml: new Map(),
    env: new Map(),
    dockerfile: new Map(),
    compose: new Map(),
  };
}

function createMockDetectorContext(overrides: Partial<DetectorContext> = {}): DetectorContext {
  return {
    fileInventory: createMockFileInventory(),
    parsedFiles: createMockParsedCache(),
    projectRoot: "/test",
    config: {
      maxFileSize: 1024 * 1024,
      maxFiles: 1000,
      maxDirectoryDepth: 10,
      maxTotalBytesRead: 10 * 1024 * 1024,
      maxConcurrency: 4,
      scanTimeoutMs: 30000,
      ignoredDirectories: [],
      ignoredFiles: [],
      enableEnvironmentDiscovery: true,
      environmentDiscoveryPolicy: "safe",
    },
    cancellationToken: new CancellationToken(),
    ...overrides,
  };
}

function createMockDetectorResult<T>(detections: T[] = []): DetectorResult<T> {
  return {
    detectorId: "test",
    detections: Object.freeze([...detections]),
    warnings: Object.freeze([]),
    errors: Object.freeze([]),
    executionTimeMs: 10,
  };
}

function createMockWarning(): ScannerWarning {
  return {
    code: "TEST_WARNING",
    message: "Test warning",
    detectorId: "test",
  };
}

function createMockError(): DetectorError {
  return {
    code: "TEST_ERROR",
    message: "Test error",
    detectorId: "test",
  };
}

// Test detector implementation
class TestDetector extends AbstractDetector<{ name: string }> {
  public override readonly identity: DetectorIdentity;
  public override readonly applicability: DetectorApplicability;

  constructor(
    id: string,
    applicability: DetectorApplicability = createMockApplicability(),
    identity?: DetectorIdentity,
  ) {
    super();
    this.identity = identity ?? createMockDetector({ id });
    this.applicability = applicability;
  }

  public async detect(_context: DetectorContext): Promise<DetectorResult<{ name: string }>> {
    return createMockDetectorResult([{ name: "test" }]);
  }

  public override createEvidence = super.createEvidence;
  public override createResult = super.createResult;
  public override createWarning = super.createWarning;
  public override createError = super.createError;
  public override createConfidence = super.createConfidence;

  public override customApplicabilityCheck(_context: DetectorContext): boolean {
    return true;
  }
}

describe("registry.ts", () => {
  let registry: DetectorRegistry;

  beforeEach(() => {
    registry = new DetectorRegistry();
  });

  describe("DetectorRegistry", () => {
    describe("register", () => {
      it("registers a detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);

        expect(registry.get("detector1")).toBe(detector);
        expect(registry.getRegisteredIds()).toContain("detector1");
      });

      it("registers detector with priority", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");

        registry.register(detector1, 10);
        registry.register(detector2, 5);

        const all = registry.getAll();
        expect(all[0]?.identity.id).toBe("detector1");
        expect(all[1]?.identity.id).toBe("detector2");
      });

      it("throws on duplicate registration", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector1");

        registry.register(detector1);

        expect(() => registry.register(detector2)).toThrow(
          'Detector with id "detector1" is already registered',
        );
      });

      it("adds detector to category index", () => {
        const detector = new TestDetector("detector1", createMockApplicability());
        registry.register(detector);

        const byCategory = registry.getByCategory("language");
        expect(byCategory).toHaveLength(1);
        expect(byCategory[0]?.identity.id).toBe("detector1");
      });
    });

    describe("unregister", () => {
      it("unregisters existing detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);

        const result = registry.unregister("detector1");

        expect(result).toBe(true);
        expect(registry.get("detector1")).toBeUndefined();
        expect(registry.getRegisteredIds()).not.toContain("detector1");
      });

      it("returns false for non-existent detector", () => {
        const result = registry.unregister("nonexistent");
        expect(result).toBe(false);
      });

      it("removes detector from category index", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);
        registry.unregister("detector1");

        const byCategory = registry.getByCategory("language");
        expect(byCategory).toHaveLength(0);
      });
    });

    describe("get", () => {
      it("returns detector by id", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);

        expect(registry.get("detector1")).toBe(detector);
      });

      it("returns undefined for non-existent detector", () => {
        expect(registry.get("nonexistent")).toBeUndefined();
      });
    });

    describe("getAll", () => {
      it("returns empty array for empty registry", () => {
        expect(registry.getAll()).toHaveLength(0);
      });

      it("returns all enabled detectors sorted by priority", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        const detector3 = new TestDetector("detector3");

        registry.register(detector1, 10);
        registry.register(detector2, 5);
        registry.register(detector3, 15);

        const all = registry.getAll();
        expect(all).toHaveLength(3);
        expect(all[0]?.identity.id).toBe("detector3");
        expect(all[1]?.identity.id).toBe("detector1");
        expect(all[2]?.identity.id).toBe("detector2");
      });

      it("excludes disabled detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);
        registry.disable("detector1");

        const all = registry.getAll();
        expect(all).toHaveLength(1);
        expect(all[0]?.identity.id).toBe("detector2");
      });
    });

    describe("getByCategory", () => {
      it("returns empty array for an unregistered category", () => {
        expect(registry.getByCategory("language")).toHaveLength(0);
      });

      it("returns detectors for category", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector(
          "detector2",
          createMockApplicability(),
          createMockDetector({ id: "detector2", category: "framework" }),
        );
        registry.register(detector1);
        registry.register(detector2);

        const languageDetectors = registry.getByCategory("language");
        expect(languageDetectors).toHaveLength(1);
        expect(languageDetectors[0]?.identity.id).toBe("detector1");
      });

      it("excludes disabled detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);
        registry.disable("detector1");

        const languageDetectors = registry.getByCategory("language");
        expect(languageDetectors).toHaveLength(1);
        expect(languageDetectors[0]?.identity.id).toBe("detector2");
      });
    });

    describe("getApplicable", () => {
      it("returns applicable detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector(
          "detector2",
          createMockApplicability({ requiredFiles: ["package.json"] }),
        );
        registry.register(detector1);
        registry.register(detector2);

        const context = createMockDetectorContext({
          fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
        });

        const applicable = registry.getApplicable(context);
        expect(applicable).toHaveLength(2);
      });

      it("filters out non-applicable detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector(
          "detector2",
          createMockApplicability({ requiredFiles: ["missing.json"] }),
        );
        registry.register(detector1);
        registry.register(detector2);

        const context = createMockDetectorContext({
          fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
        });

        const applicable = registry.getApplicable(context);
        expect(applicable).toHaveLength(1);
        expect(applicable[0]?.identity.id).toBe("detector1");
      });

      it("respects enabled/disabled state", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);
        registry.disable("detector1");

        const context = createMockDetectorContext();
        const applicable = registry.getApplicable(context);

        expect(applicable).toHaveLength(1);
        expect(applicable[0]?.identity.id).toBe("detector2");
      });
    });

    describe("enable/disable", () => {
      it("enables disabled detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);
        registry.disable("detector1");

        const result = registry.enable("detector1");

        expect(result).toBe(true);
        expect(registry.getAll()).toHaveLength(1);
      });

      it("returns false for non-existent detector", () => {
        const result = registry.enable("nonexistent");
        expect(result).toBe(false);
      });

      it("disables enabled detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);

        const result = registry.disable("detector1");

        expect(result).toBe(true);
        expect(registry.getAll()).toHaveLength(0);
      });

      it("returns false for non-existent detector", () => {
        const result = registry.disable("nonexistent");
        expect(result).toBe(false);
      });

      it("setEnabled enables multiple detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);
        registry.disable("detector1");
        registry.disable("detector2");

        registry.setEnabled(["detector1", "detector2"], true);

        expect(registry.getAll()).toHaveLength(2);
      });

      it("setEnabled disables multiple detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);

        registry.setEnabled(["detector1", "detector2"], false);

        expect(registry.getAll()).toHaveLength(0);
      });
    });

    describe("isEnabled", () => {
      it("returns true for enabled detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);
        expect(registry.isEnabled("detector1")).toBe(true);
      });

      it("returns false for disabled detector", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);
        registry.disable("detector1");
        expect(registry.isEnabled("detector1")).toBe(false);
      });

      it("returns false for non-existent detector", () => {
        expect(registry.isEnabled("nonexistent")).toBe(false);
      });
    });

    describe("getRegisteredIds", () => {
      it("returns all registered ids", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);

        const ids = registry.getRegisteredIds();
        expect(ids).toContain("detector1");
        expect(ids).toContain("detector2");
      });

      it("includes disabled detectors", () => {
        const detector = new TestDetector("detector1");
        registry.register(detector);
        registry.disable("detector1");

        const ids = registry.getRegisteredIds();
        expect(ids).toContain("detector1");
      });
    });

    describe("clear", () => {
      it("removes all detectors", () => {
        const detector1 = new TestDetector("detector1");
        const detector2 = new TestDetector("detector2");
        registry.register(detector1);
        registry.register(detector2);

        registry.clear();

        expect(registry.getAll()).toHaveLength(0);
        expect(registry.getRegisteredIds()).toHaveLength(0);
      });
    });
  });

  describe("AbstractDetector", () => {
    it("checks required files", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredFiles: ["package.json"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
      });

      expect(detector.isApplicable(context)).toBe(true);
    });

    it("fails when required files missing", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredFiles: ["missing.json"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
      });

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("checks required paths", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredPaths: ["src/"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("src/index.ts")]),
      });

      expect(detector.isApplicable(context)).toBe(true);
    });

    it("fails when required paths missing", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredPaths: ["missing/"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("src/index.ts")]),
      });

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("checks required extensions", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredExtensions: [".ts"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("index.ts")]),
      });

      expect(detector.isApplicable(context)).toBe(true);
    });

    it("fails when required extensions missing", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredExtensions: [".go"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("index.ts")]),
      });

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("checks required dependencies", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredDependencies: ["express"] }),
      );
      const context = createMockDetectorContext({
        parsedFiles: {
          json: new Map([["package.json", { dependencies: { express: "^4.0.0" } }]]),
          yaml: new Map(),
          toml: new Map(),
          env: new Map(),
          dockerfile: new Map(),
          compose: new Map(),
        },
      });

      expect(detector.isApplicable(context)).toBe(true);
    });

    it("fails when required dependencies missing", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredDependencies: ["missing"] }),
      );
      const context = createMockDetectorContext({
        parsedFiles: {
          json: new Map([["package.json", { dependencies: { express: "^4.0.0" } }]]),
          yaml: new Map(),
          toml: new Map(),
          env: new Map(),
          dockerfile: new Map(),
          compose: new Map(),
        },
      });

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("checks required manifests", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredManifests: ["package.json"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
      });

      expect(detector.isApplicable(context)).toBe(true);
    });

    it("fails when required manifests missing", () => {
      const detector = new TestDetector(
        "detector1",
        createMockApplicability({ requiredManifests: ["missing.json"] }),
      );
      const context = createMockDetectorContext({
        fileInventory: createMockFileInventory([createMockFileEntry("package.json")]),
      });

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("uses customApplicabilityCheck", () => {
      class CustomDetector extends AbstractDetector<{ name: string }> {
        public override readonly identity = createMockDetector({ id: "custom" });
        public override readonly applicability = createMockApplicability();
        public override customApplicabilityCheck(_context: DetectorContext): boolean {
          return false;
        }
        public async detect(_context: DetectorContext) {
          return createMockDetectorResult<{ name: string }>();
        }
      }

      const detector = new CustomDetector();
      const context = createMockDetectorContext();

      expect(detector.isApplicable(context)).toBe(false);
    });

    it("createEvidence creates evidence with location", () => {
      const detector = new TestDetector("detector1");
      const evidence = detector.createEvidence(
        "file-extension",
        "test.ts",
        "Found TypeScript",
        "detector1",
        {
          relativePath: "test.ts",
          line: 10,
          column: 5,
        },
      );

      expect(evidence.type).toBe("file-extension");
      expect(evidence.source).toBe("test.ts");
      expect(evidence.detail).toBe("Found TypeScript");
      expect(evidence.detectorId).toBe("detector1");
      expect(evidence.location).toEqual({ relativePath: "test.ts", line: 10, column: 5 });
    });

    it("createEvidence works without location", () => {
      const detector = new TestDetector("detector1");
      const evidence = detector.createEvidence(
        "file-extension",
        "test.ts",
        "Found TypeScript",
        "detector1",
      );

      expect(evidence.location).toBeUndefined();
    });

    it("createResult creates proper result structure", () => {
      const detector = new TestDetector("detector1");
      const result = detector.createResult(
        [{ name: "test" }],
        [createMockWarning()],
        [createMockError()],
        100,
      );

      expect(result.detectorId).toBe("detector1");
      expect(result.detections).toHaveLength(1);
      expect(result.warnings).toHaveLength(1);
      expect(result.errors).toHaveLength(1);
      expect(result.executionTimeMs).toBe(100);
    });

    it("createWarning creates proper warning", () => {
      const detector = new TestDetector("detector1");
      const warning = detector.createWarning("TEST_CODE", "Test message", "test.ts");

      expect(warning.code).toBe("TEST_CODE");
      expect(warning.message).toBe("Test message");
      expect(warning.detectorId).toBe("detector1");
      expect(warning.filePath).toBe("test.ts");
    });

    it("createError creates proper error", () => {
      const detector = new TestDetector("detector1");
      const error = detector.createError("TEST_CODE", "Test error", "test.ts", new Error("cause"));

      expect(error.code).toBe("TEST_CODE");
      expect(error.message).toBe("Test error");
      expect(error.detectorId).toBe("detector1");
      expect(error.filePath).toBe("test.ts");
      expect(error.cause).toBeInstanceOf(Error);
    });

    it("createConfidence validates range", () => {
      const detector = new TestDetector("detector1");
      expect(detector.createConfidence(0.5)).toBe(0.5);
      expect(detector.createConfidence(0)).toBe(0);
      expect(detector.createConfidence(1)).toBe(1);
    });

    it("createConfidence throws on invalid values", () => {
      const detector = new TestDetector("detector1");
      expect(() => detector.createConfidence(-0.1)).toThrow(
        "Confidence must be a finite number between 0 and 1",
      );
      expect(() => detector.createConfidence(1.1)).toThrow(
        "Confidence must be a finite number between 0 and 1",
      );
      expect(() => detector.createConfidence(NaN)).toThrow(
        "Confidence must be a finite number between 0 and 1",
      );
      expect(() => detector.createConfidence(Infinity)).toThrow(
        "Confidence must be a finite number between 0 and 1",
      );
    });
  });

  describe("globalDetectorRegistry", () => {
    it("is an instance of DetectorRegistry", () => {
      expect(globalDetectorRegistry).toBeInstanceOf(DetectorRegistry);
    });

    it("can be used to register detectors", () => {
      const initialCount = globalDetectorRegistry.getRegisteredIds().length;
      const detector = new TestDetector("global-test");
      globalDetectorRegistry.register(detector);

      expect(globalDetectorRegistry.getRegisteredIds().length).toBe(initialCount + 1);
      expect(globalDetectorRegistry.get("global-test")).toBe(detector);

      // Clean up
      globalDetectorRegistry.unregister("global-test");
    });
  });
});

// Need to import path
import path from "node:path";
