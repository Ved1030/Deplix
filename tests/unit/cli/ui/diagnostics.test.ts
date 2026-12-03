import { describe, expect, it, vi } from "vitest";
import { renderFinding, renderFindings, renderFindingsCompact, createJsonFindingRenderer } from "../../../../src/cli/ui/diagnostics.js";
import type { DiagnosticFinding } from "../../../../src/types/index.js";

describe("Diagnostics UI", () => {
  describe("renderFinding", () => {
    it("renders a single finding", () => {
      const finding: DiagnosticFinding = {
        id: "finding-1",
        ruleId: "TEST_RULE",
        title: "Test finding",
        description: "Test description",
        severity: "error",
        category: "config",
        evidence: ["evidence1"],
        location: { file: "test.ts", line: 1, column: 1, relativePath: "test.ts" },
        repairAvailable: false,
        confidence: 0.9,
        recommendedAction: "Fix it",
      };

      const result = renderFinding(finding);
      expect(typeof result).toBe("string");
      expect(result).toContain("Test finding");
    });
  });

  describe("renderFindings", () => {
    it("returns 'No issues found.' for empty findings", () => {
      const result = renderFindings([]);
      expect(typeof result).toBe("string");
      expect(result).toBe("No issues found.");
    });

    it("renders findings with all severity levels", () => {
      const findings: DiagnosticFinding[] = [
        {
          id: "finding-1",
          ruleId: "RULE_1",
          title: "Missing required config",
          description: "Config is missing",
          severity: "error",
          category: "config",
          evidence: ["config.json:1:1"],
          location: { file: "config.json", line: 1, column: 1, relativePath: "config.json" },
          repairAvailable: false,
          confidence: 0.9,
          recommendedAction: "Add config",
        },
        {
          id: "finding-2",
          ruleId: "RULE_2",
          title: "Weak permissions",
          description: "Permissions are weak",
          severity: "warning",
          category: "security",
          evidence: ["deploy.sh:10"],
          location: { file: "deploy.sh", line: 10, column: 5, relativePath: "deploy.sh" },
          repairAvailable: true,
          confidence: 0.8,
          recommendedAction: "Strengthen permissions",
        },
        {
          id: "finding-3",
          ruleId: "RULE_3",
          title: "Large bundle size",
          description: "Bundle is large",
          severity: "info",
          category: "performance",
          evidence: [],
          location: { file: "bundle.js", line: 1, column: 1, relativePath: "bundle.js" },
          repairAvailable: false,
          confidence: 0.7,
          recommendedAction: "Optimize bundle",
        },
      ];

      const result = renderFindings(findings);
      expect(typeof result).toBe("string");
      expect(result).toContain("Missing required config");
      expect(result).toContain("Weak permissions");
      expect(result).toContain("Large bundle size");
    });
  });

  describe("renderFindingsCompact", () => {
    it("returns message for empty findings", () => {
      const result = renderFindingsCompact([]);
      expect(typeof result).toBe("string");
      expect(result).toContain("No issues found");
    });

    it("renders findings in compact format", () => {
      const findings: DiagnosticFinding[] = [
        {
          id: "finding-1",
          ruleId: "RULE_1",
          title: "Test finding",
          description: "Test description",
          severity: "error",
          category: "config",
          evidence: ["evidence1"],
          location: { file: "test.ts", line: 1, column: 1, relativePath: "test.ts" },
          repairAvailable: false,
          confidence: 0.9,
          recommendedAction: "Fix it",
        },
      ];

      const result = renderFindingsCompact(findings);
      expect(typeof result).toBe("string");
      expect(result).toContain("Test finding");
    });
  });

  describe("createJsonFindingRenderer", () => {
    it("creates a JSON renderer function", () => {
      const renderer = createJsonFindingRenderer();
      expect(typeof renderer).toBe("function");

      const finding: DiagnosticFinding = {
        id: "finding-1",
        ruleId: "TEST_RULE",
        title: "Test finding",
        description: "Test description",
        severity: "error",
        category: "config",
        evidence: ["evidence1"],
        location: { file: "test.ts", line: 1, column: 1, relativePath: "test.ts" },
        repairAvailable: false,
        confidence: 0.9,
        recommendedAction: "Fix it",
      };

      const result = renderer(finding);
      expect(result).toEqual({
        id: "finding-1",
        ruleId: "TEST_RULE",
        title: "Test finding",
        description: "Test description",
        severity: "error",
        category: "config",
        evidence: ["evidence1"],
        location: finding.location,
        repairAvailable: false,
        confidence: 0.9,
        recommendedAction: "Fix it",
      });
    });
  });
});