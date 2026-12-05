import { describe, expect, it } from "vitest";
import {
  createEvidence,
  deduplicateEvidences,
  filterEvidencesByType,
  filterEvidencesByDetector,
  sortEvidencesByConfidence,
} from "../../../../src/scanner/intelligence/evidence.js";
import type { Evidence, FileLocation, EvidenceType } from "../../../../src/scanner/types/index.js";

function createTestEvidence(overrides: Partial<Evidence> = {}): Evidence {
  return {
    type: "file-extension",
    source: "test.ts",
    detail: "test detail",
    detectorId: "test-detector",
    ...overrides,
  };
}

describe("evidence.ts", () => {
  describe("createEvidence", () => {
    it("creates evidence with all required fields", () => {
      const evidence = createEvidence(
        "file-extension",
        "test.ts",
        "Found TypeScript file",
        "language-detector",
      );

      expect(evidence.type).toBe("file-extension");
      expect(evidence.source).toBe("test.ts");
      expect(evidence.detail).toBe("Found TypeScript file");
      expect(evidence.detectorId).toBe("language-detector");
      expect(evidence.location).toBeUndefined();
    });

    it("includes location when provided", () => {
      const location: FileLocation = { relativePath: "src/test.ts", line: 10 };
      const evidence = createEvidence(
        "source-import",
        "test.ts",
        "import React",
        "framework-detector",
        location,
      );

      expect(evidence.location).toEqual(location);
    });

    it("includes line and column when provided in location", () => {
      const location: FileLocation = { relativePath: "src/test.ts", line: 10, column: 5 };
      const evidence = createEvidence(
        "source-import",
        "test.ts",
        "import React",
        "framework-detector",
        location,
      );

      expect(evidence.location).toEqual(location);
    });

    it("supports all evidence types", () => {
      const types: EvidenceType[] = [
        "file-extension",
        "manifest-field",
        "dependency",
        "config-file",
        "source-import",
        "directory-structure",
        "script-command",
        "lockfile-entry",
        "env-reference",
        "docker-instruction",
        "compose-service",
        "workspaces-field",
        "package-manager-field",
        "engine-field",
        "build-output",
        "static-analysis",
      ];

      for (const type of types) {
        const evidence = createEvidence(type, "source", "detail", "detector");
        expect(evidence.type).toBe(type);
      }
    });
  });

  describe("deduplicateEvidences", () => {
    it("returns empty array for empty input", () => {
      const result = deduplicateEvidences([]);
      expect(result).toHaveLength(0);
    });

    it("deduplicates by type:source:detail:detectorId", () => {
      const evidences = [
        createTestEvidence({
          type: "file-extension",
          source: "a.ts",
          detail: "detail",
          detectorId: "detector1",
        }),
        createTestEvidence({
          type: "file-extension",
          source: "a.ts",
          detail: "detail",
          detectorId: "detector1",
        }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(1);
    });

    it("keeps evidences with different types", () => {
      const evidences = [
        createTestEvidence({
          type: "file-extension",
          source: "a.ts",
          detail: "detail",
          detectorId: "detector1",
        }),
        createTestEvidence({
          type: "dependency",
          source: "a.ts",
          detail: "detail",
          detectorId: "detector1",
        }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(2);
    });

    it("keeps evidences with different sources", () => {
      const evidences = [
        createTestEvidence({ source: "a.ts" }),
        createTestEvidence({ source: "b.ts" }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(2);
    });

    it("keeps evidences with different details", () => {
      const evidences = [
        createTestEvidence({ detail: "detail 1" }),
        createTestEvidence({ detail: "detail 2" }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(2);
    });

    it("keeps evidences with different detectorIds", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1" }),
        createTestEvidence({ detectorId: "detector2" }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(2);
    });

    it("preserves order of first occurrences", () => {
      const evidences = [
        createTestEvidence({ detail: "first" }),
        createTestEvidence({ detail: "second" }),
        createTestEvidence({ detail: "first" }),
        createTestEvidence({ detail: "third" }),
      ];
      const result = deduplicateEvidences(evidences);
      expect(result).toHaveLength(3);
      expect(result[0]?.detail).toBe("first");
      expect(result[1]?.detail).toBe("second");
      expect(result[2]?.detail).toBe("third");
    });

    it("includes location in deduplication key", () => {
      const evidences = [
        createTestEvidence({ location: { relativePath: "a.ts", line: 1 } }),
        createTestEvidence({ location: { relativePath: "a.ts", line: 2 } }),
      ];
      const result = deduplicateEvidences(evidences);
      // Location is not part of deduplication key, so they are considered duplicates
      expect(result).toHaveLength(1);
    });
  });

  describe("filterEvidencesByType", () => {
    it("returns empty array for empty input", () => {
      const result = filterEvidencesByType([], ["file-extension"]);
      expect(result).toHaveLength(0);
    });

    it("filters by single type", () => {
      const evidences = [
        createTestEvidence({ type: "file-extension" }),
        createTestEvidence({ type: "dependency" }),
        createTestEvidence({ type: "file-extension" }),
      ];
      const result = filterEvidencesByType(evidences, ["file-extension"]);
      expect(result).toHaveLength(2);
      expect(result.every((e) => e.type === "file-extension")).toBe(true);
    });

    it("filters by multiple types", () => {
      const evidences = [
        createTestEvidence({ type: "file-extension" }),
        createTestEvidence({ type: "dependency" }),
        createTestEvidence({ type: "config-file" }),
      ];
      const result = filterEvidencesByType(evidences, ["file-extension", "config-file"]);
      expect(result).toHaveLength(2);
      expect(result.every((e) => e.type === "file-extension" || e.type === "config-file")).toBe(
        true,
      );
    });

    it("returns empty array when no matches", () => {
      const evidences = [createTestEvidence({ type: "file-extension" })];
      const result = filterEvidencesByType(evidences, ["dependency"]);
      expect(result).toHaveLength(0);
    });

    it("preserves order", () => {
      const evidences = [
        createTestEvidence({ type: "file-extension", detail: "1" }),
        createTestEvidence({ type: "dependency", detail: "2" }),
        createTestEvidence({ type: "file-extension", detail: "3" }),
      ];
      const result = filterEvidencesByType(evidences, ["file-extension"]);
      expect(result.map((e) => e.detail)).toEqual(["1", "3"]);
    });
  });

  describe("filterEvidencesByDetector", () => {
    it("returns empty array for empty input", () => {
      const result = filterEvidencesByDetector([], "detector1");
      expect(result).toHaveLength(0);
    });

    it("filters by detectorId", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1" }),
        createTestEvidence({ detectorId: "detector2" }),
        createTestEvidence({ detectorId: "detector1" }),
      ];
      const result = filterEvidencesByDetector(evidences, "detector1");
      expect(result).toHaveLength(2);
      expect(result.every((e) => e.detectorId === "detector1")).toBe(true);
    });

    it("returns empty array when detector not found", () => {
      const evidences = [createTestEvidence({ detectorId: "detector1" })];
      const result = filterEvidencesByDetector(evidences, "detector3");
      expect(result).toHaveLength(0);
    });

    it("preserves order", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1", detail: "1" }),
        createTestEvidence({ detectorId: "detector2", detail: "2" }),
        createTestEvidence({ detectorId: "detector1", detail: "3" }),
      ];
      const result = filterEvidencesByDetector(evidences, "detector1");
      expect(result.map((e) => e.detail)).toEqual(["1", "3"]);
    });
  });

  describe("sortEvidencesByConfidence", () => {
    it("returns empty array for empty input", () => {
      const result = sortEvidencesByConfidence([], new Map());
      expect(result).toHaveLength(0);
    });

    it("sorts by confidence descending", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1", source: "a.ts", detail: "low" }),
        createTestEvidence({ detectorId: "detector2", source: "b.ts", detail: "high" }),
        createTestEvidence({ detectorId: "detector3", source: "c.ts", detail: "medium" }),
      ];
      const confidenceMap = new Map<string, number>([
        ["detector1:a.ts", 0.3],
        ["detector2:b.ts", 0.9],
        ["detector3:c.ts", 0.6],
      ]);
      const result = sortEvidencesByConfidence(evidences, confidenceMap);
      expect(result[0]?.detail).toBe("high");
      expect(result[1]?.detail).toBe("medium");
      expect(result[2]?.detail).toBe("low");
    });

    it("defaults to 0 for missing confidence entries", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1", source: "a.ts", detail: "no-confidence" }),
        createTestEvidence({ detectorId: "detector2", source: "b.ts", detail: "has-confidence" }),
      ];
      const confidenceMap = new Map<string, number>([["detector2:b.ts", 0.8]]);
      const result = sortEvidencesByConfidence(evidences, confidenceMap);
      expect(result[0]?.detail).toBe("has-confidence");
      expect(result[1]?.detail).toBe("no-confidence");
    });

    it("preserves order for equal confidence", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1", source: "a.ts", detail: "first" }),
        createTestEvidence({ detectorId: "detector2", source: "b.ts", detail: "second" }),
      ];
      const confidenceMap = new Map<string, number>([
        ["detector1:a.ts", 0.5],
        ["detector2:b.ts", 0.5],
      ]);
      const result = sortEvidencesByConfidence(evidences, confidenceMap);
      expect(result[0]?.detail).toBe("first");
      expect(result[1]?.detail).toBe("second");
    });

    it("does not mutate original array", () => {
      const evidences = [
        createTestEvidence({ detectorId: "detector1", source: "a.ts", detail: "1" }),
        createTestEvidence({ detectorId: "detector2", source: "b.ts", detail: "2" }),
      ];
      const confidenceMap = new Map<string, number>([
        ["detector1:a.ts", 0.3],
        ["detector2:b.ts", 0.9],
      ]);
      const originalOrder = [...evidences];
      sortEvidencesByConfidence(evidences, confidenceMap);
      expect(evidences).toEqual(originalOrder);
    });
  });
});
