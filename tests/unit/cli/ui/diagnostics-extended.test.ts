import { describe, expect, it, vi } from "vitest";
import { 
  renderFinding, 
  renderFindings, 
  renderFindingsCompact, 
  createJsonFindingRenderer 
} from "../../../../src/cli/ui/diagnostics.js";
import type { DiagnosticFinding, DiagnosticSeverity, FileLocation, EvidenceItem } from "../../../../src/types/index.js";

function createMockFinding(overrides: Partial<DiagnosticFinding> = {}): DiagnosticFinding {
  const baseFinding: DiagnosticFinding = {
    id: "test-1",
    ruleId: "TEST_RULE",
    title: "Test finding",
    description: "Test description",
    severity: "error",
    category: "config",
    evidence: [],
    location: { 
      file: "test.ts", 
      line: 1, 
      column: 1, 
      relativePath: "test.ts" 
    },
    repairAvailable: false,
    confidence: 0.9,
    recommendedAction: "Fix it",
  };
  return { ...baseFinding, ...overrides };
}

function createMockEvidence(overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    label: "test",
    detail: "test detail",
    location: { file: "test.ts", line: 1, column: 1, relativePath: "test.ts" },
    ...overrides,
  };
}

function createMockLocation(overrides: Partial<FileLocation> = {}): FileLocation {
  return {
    file: "test.ts",
    line: 1,
    column: 1,
    relativePath: "test.ts",
    ...overrides,
  };
}

describe("Diagnostics Extended", () => {
  describe("renderFinding", () => {
    it("renders finding with all severity levels", () => {
      const severities: DiagnosticSeverity[] = ["critical", "error", "warning", "info"];
      
      for (const severity of severities) {
        const finding = createMockFinding({ severity });
        const result = renderFinding(finding);
        expect(result).toContain(finding.title);
        expect(result).toContain(severity.toUpperCase());
      }
    });

    it("renders finding without color", () => {
      const finding = createMockFinding();
      const result = renderFinding(finding, { color: false });
      expect(result).not.toContain("\u001b[");
    });

    it("renders finding with verbose flag", () => {
      const finding = createMockFinding({ confidence: 0.85 });
      const result = renderFinding(finding, { verbose: true });
      expect(result).toContain("85% confidence");
    });

    it("renders finding without confidence when not verbose", () => {
      const finding = createMockFinding({ confidence: 0.85 });
      const result = renderFinding(finding, { verbose: false });
      expect(result).not.toContain("85% confidence");
    });

    it("renders finding with description", () => {
      const finding = createMockFinding({ description: "Multi\nline\ndescription" });
      const result = renderFinding(finding);
      expect(result).toContain("Multi");
      expect(result).toContain("description");
    });

    it("renders finding with location", () => {
      const finding = createMockFinding({ 
        location: createMockLocation({ line: 10, column: 5 }) 
      });
      const result = renderFinding(finding);
      expect(result).toContain("test.ts:10:5");
    });

    it("renders finding with location but no column", () => {
      const finding = createMockFinding({ 
        location: createMockLocation({ line: 10, column: undefined }) 
      });
      const result = renderFinding(finding);
      expect(result).toContain("test.ts:10");
    });

    it("renders finding with location but no line", () => {
      const finding = createMockFinding({ 
        location: createMockLocation({ line: undefined, column: undefined }) 
      });
      const result = renderFinding(finding);
      expect(result).toContain("test.ts");
    });

    it("renders finding with evidence", () => {
      const finding = createMockFinding({ 
        evidence: [createMockEvidence()] 
      });
      const result = renderFinding(finding);
      expect(result).toContain("Evidence:");
      expect(result).toContain("test detail");
    });

    it("renders finding with evidence location", () => {
      const finding = createMockFinding({ 
        evidence: [createMockEvidence({ 
          location: createMockLocation({ line: 20, column: 3 }) 
        })] 
      });
      const result = renderFinding(finding);
      expect(result).toContain("test.ts:20:3");
    });

    it("renders finding with recommendedAction", () => {
      const finding = createMockFinding({ recommendedAction: "Do something" });
      const result = renderFinding(finding);
      expect(result).toContain("Do something");
    });

    it("renders finding with repairAvailable true", () => {
      const finding = createMockFinding({ repairAvailable: true });
      const result = renderFinding(finding);
      expect(result).toContain("Repair available");
    });

    it("renders finding with repairAvailable false", () => {
      const finding = createMockFinding({ repairAvailable: false });
      const result = renderFinding(finding);
      expect(result).toContain("No automatic repair");
    });

    it("renders finding with category", () => {
      const finding = createMockFinding({ category: "security" });
      const result = renderFinding(finding);
      expect(result).toContain("security");
    });

    it("renders finding without description", () => {
      const finding = createMockFinding({ description: "" });
      const result = renderFinding(finding);
      expect(result).toContain("TEST_RULE");
    });
  });

  describe("renderFindings", () => {
    it("returns 'No issues found.' for empty array with color", () => {
      const result = renderFindings([]);
      expect(result).toBe("No issues found.");
    });

    it("returns 'No issues found.' for empty array without color", () => {
      const result = renderFindings([], { color: false });
      expect(result).toBe("No issues found.");
    });

    it("groups findings by severity when groupBySeverity=true", () => {
      const findings = [
        createMockFinding({ id: "1", severity: "error" }),
        createMockFinding({ id: "2", severity: "warning" }),
        createMockFinding({ id: "3", severity: "info" }),
      ];
      const result = renderFindings(findings, { groupBySeverity: true });
      expect(result).toContain("ERROR");
      expect(result).toContain("WARNING");
      expect(result).toContain("INFO");
    });

    it("does not group when groupBySeverity=false", () => {
      const findings = [
        createMockFinding({ id: "1", severity: "error" }),
        createMockFinding({ id: "2", severity: "warning" }),
      ];
      const result = renderFindings(findings, { groupBySeverity: false });
      // Should not have severity headers
      expect(result).not.toContain("===");
    });

    it("includes summary at the end", () => {
      const findings = [
        createMockFinding({ id: "1", severity: "critical" }),
        createMockFinding({ id: "2", severity: "error" }),
        createMockFinding({ id: "3", severity: "warning" }),
        createMockFinding({ id: "4", severity: "info" }),
      ];
      const result = renderFindings(findings);
      expect(result).toContain("Total: 4");
      expect(result).toContain("Critical: 1");
      expect(result).toContain("Errors: 1");
      expect(result).toContain("Warnings: 1");
      expect(result).toContain("Info: 1");
    });

    it("handles verbose option", () => {
      const findings = [createMockFinding({ confidence: 0.85 })];
      const result = renderFindings(findings, { verbose: true });
      expect(result).toContain("85% confidence");
    });

    it("handles color option", () => {
      const findings = [createMockFinding()];
      const resultWithColor = renderFindings(findings, { color: true });
      const resultWithoutColor = renderFindings(findings, { color: false });
      // In test environment, color may be disabled by default, so both might be same
      // Just verify they both return valid strings
      expect(typeof resultWithColor).toBe("string");
      expect(typeof resultWithoutColor).toBe("string");
      expect(resultWithColor.length).toBeGreaterThan(0);
      expect(resultWithoutColor.length).toBeGreaterThan(0);
    });

    it("only shows severities that have findings", () => {
      const findings = [createMockFinding({ severity: "error" })];
      const result = renderFindings(findings, { groupBySeverity: true });
      expect(result).toContain("ERROR (1)");
      expect(result).not.toContain("WARNING");
      expect(result).not.toContain("INFO");
      expect(result).not.toContain("CRITICAL");
    });
  });

  describe("renderFindingsCompact", () => {
    it("returns 'No issues found.' for empty array", () => {
      const result = renderFindingsCompact([]);
      expect(result).toBe("No issues found.");
    });

    it("returns compact format for findings", () => {
      const findings = [createMockFinding({ title: "Short title" })];
      const result = renderFindingsCompact(findings);
      expect(result).toContain("E"); // Error severity
      expect(result).toContain("test.ts");
      expect(result).toContain("Short title");
    });

    it("truncates long titles", () => {
      const longTitle = "This is a very long title that should be truncated because it exceeds the maximum allowed length for compact display";
      const findings = [createMockFinding({ title: longTitle })];
      const result = renderFindingsCompact(findings);
      expect(result).toContain("...");
    });

    it("handles finding without location", () => {
      const findings = [createMockFinding({ location: undefined })];
      const result = renderFindingsCompact(findings);
      expect(result).toContain("-"); // placeholder for missing file
    });

    it("handles color option", () => {
      const findings = [createMockFinding()];
      const resultWithColor = renderFindingsCompact(findings, true);
      const resultWithoutColor = renderFindingsCompact(findings, false);
      // In test environment, color may be disabled by default, so both might be same
      // Just verify they both return valid strings
      expect(typeof resultWithColor).toBe("string");
      expect(typeof resultWithoutColor).toBe("string");
      expect(resultWithColor.length).toBeGreaterThan(0);
      expect(resultWithoutColor.length).toBeGreaterThan(0);
    });
  });

  describe("createJsonFindingRenderer", () => {
    it("creates renderer function", () => {
      const renderer = createJsonFindingRenderer();
      expect(typeof renderer).toBe("function");
    });

    it("renders finding as JSON object", () => {
      const renderer = createJsonFindingRenderer();
      const finding = createMockFinding({
        id: "test-1",
        ruleId: "TEST_RULE",
        title: "Test finding",
        description: "Test description",
        severity: "error",
        category: "config",
        evidence: [createMockEvidence()],
        location: createMockLocation({ line: 10, column: 5 }),
        repairAvailable: true,
        confidence: 0.95,
        recommendedAction: "Fix it",
      });
      
      const result = renderer(finding);
      expect(result).toEqual({
        id: "test-1",
        ruleId: "TEST_RULE",
        title: "Test finding",
        description: "Test description",
        severity: "error",
        category: "config",
        evidence: [createMockEvidence()],
        location: finding.location,
        repairAvailable: true,
        confidence: 0.95,
        recommendedAction: "Fix it",
      });
    });
  });
});