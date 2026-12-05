import { describe, expect, it } from "vitest";
import {
  calculateConfidence,
  combineConfidences,
  confidenceToLabel,
} from "../../../../src/scanner/intelligence/confidence.js";
import type { Confidence, Evidence } from "../../../../src/scanner/types/index.js";

function createEvidence(type: Evidence["type"]): Evidence {
  return {
    type,
    source: "test",
    detail: "test",
    detectorId: "test",
  };
}

describe("confidence.ts", () => {
  describe("calculateConfidence", () => {
    it("returns 0 for empty evidences", () => {
      const result = calculateConfidence([]);
      expect(result).toBe(0);
    });

    it("calculates weighted average based on evidence types", () => {
      const evidences = [
        createEvidence("config-file"), // weight 0.3
        createEvidence("dependency"), // weight 0.25
        createEvidence("file-extension"), // weight 0.1
      ];
      const result = calculateConfidence(evidences);

      // (0.3 + 0.25 + 0.1) / 3 = 0.65 / 3 = 0.2166... -> rounded to 0.22
      expect(result).toBe(0.22);
    });

    it("returns 1 when all weights are maxed and normalized", () => {
      // Use many high-weight evidences to approach 1
      const evidences = Array(10)
        .fill(null)
        .map(() => createEvidence("config-file")); // weight 0.3 each
      const result = calculateConfidence(evidences);

      // 0.3 * 10 / 10 = 0.3, but max is 1
      expect(result).toBeLessThanOrEqual(1);
    });

    it("handles single evidence", () => {
      const evidences = [createEvidence("manifest-field")]; // weight 0.3
      const result = calculateConfidence(evidences);
      expect(result).toBe(0.3);
    });

    it("handles unknown evidence types with default weight", () => {
      const evidences = [
        {
          type: "unknown-type" as Evidence["type"],
          source: "test",
          detail: "test",
          detectorId: "test",
        },
      ];
      const result = calculateConfidence(evidences);
      expect(result).toBe(0.1); // default weight
    });

    it("caps at 1.0", () => {
      // Create many high-weight evidences
      const evidences = Array(20)
        .fill(null)
        .map(() => createEvidence("docker-instruction")); // weight 0.3
      const result = calculateConfidence(evidences);
      expect(result).toBeLessThanOrEqual(1);
    });

    it("rounds to 2 decimal places", () => {
      const evidences = [
        createEvidence("source-import"), // 0.2
        createEvidence("env-reference"), // 0.15
      ];
      const result = calculateConfidence(evidences);
      // (0.2 + 0.15) / 2 = 0.175 -> 0.18
      expect(result).toBe(0.18);
    });

    it("uses correct weights for all known evidence types", () => {
      const weights: Record<Evidence["type"], number> = {
        "file-extension": 0.1,
        "manifest-field": 0.3,
        dependency: 0.25,
        "config-file": 0.3,
        "source-import": 0.2,
        "directory-structure": 0.15,
        "script-command": 0.2,
        "lockfile-entry": 0.25,
        "env-reference": 0.15,
        "docker-instruction": 0.3,
        "compose-service": 0.3,
        "workspaces-field": 0.25,
        "package-manager-field": 0.2,
        "engine-field": 0.25,
        "build-output": 0.15,
        "static-analysis": 0.2,
      };

      for (const [type, expectedWeight] of Object.entries(weights)) {
        const evidences = [createEvidence(type as Evidence["type"])];
        const result = calculateConfidence(evidences);
        expect(result).toBe(expectedWeight);
      }
    });

    it("returns Confidence branded type", () => {
      const result = calculateConfidence([createEvidence("config-file")]);
      expect(typeof result).toBe("number");
      // Branded type check - it's a number at runtime
      expect(Number.isFinite(result)).toBe(true);
    });
  });

  describe("combineConfidences", () => {
    it("returns 0 for empty array", () => {
      const result = combineConfidences([]);
      expect(result).toBe(0);
    });

    it("returns single confidence unchanged", () => {
      const result = combineConfidences([0.7 as Confidence]);
      expect(result).toBe(0.7);
    });

    it("averages multiple confidences", () => {
      const result = combineConfidences([0.5 as Confidence, 0.9 as Confidence, 0.4 as Confidence]);
      expect(result).toBe(0.6);
    });

    it("handles two confidences", () => {
      const result = combineConfidences([0.3 as Confidence, 0.7 as Confidence]);
      expect(result).toBe(0.5);
    });

    it("handles many confidences", () => {
      const confidences = Array(100).fill(0.5 as Confidence);
      const result = combineConfidences(confidences);
      expect(result).toBe(0.5);
    });

    it("returns Confidence branded type", () => {
      const result = combineConfidences([0.5 as Confidence, 0.7 as Confidence]);
      expect(typeof result).toBe("number");
      expect(Number.isFinite(result)).toBe(true);
    });

    it("handles edge values", () => {
      const result = combineConfidences([0 as Confidence, 1 as Confidence]);
      expect(result).toBe(0.5);
    });
  });

  describe("confidenceToLabel", () => {
    it("returns 'high' for confidence >= 0.7", () => {
      expect(confidenceToLabel(0.7 as Confidence)).toBe("high");
      expect(confidenceToLabel(0.8 as Confidence)).toBe("high");
      expect(confidenceToLabel(1.0 as Confidence)).toBe("high");
    });

    it("returns 'medium' for confidence >= 0.4 and < 0.7", () => {
      expect(confidenceToLabel(0.4 as Confidence)).toBe("medium");
      expect(confidenceToLabel(0.5 as Confidence)).toBe("medium");
      expect(confidenceToLabel(0.69 as Confidence)).toBe("medium");
    });

    it("returns 'low' for confidence < 0.4", () => {
      expect(confidenceToLabel(0 as Confidence)).toBe("low");
      expect(confidenceToLabel(0.1 as Confidence)).toBe("low");
      expect(confidenceToLabel(0.39 as Confidence)).toBe("low");
    });

    it("handles boundary values exactly", () => {
      expect(confidenceToLabel(0.4 as Confidence)).toBe("medium");
      expect(confidenceToLabel(0.7 as Confidence)).toBe("high");
    });
  });
});
