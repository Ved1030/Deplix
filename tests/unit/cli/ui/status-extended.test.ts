import { describe, expect, it, vi } from "vitest";
import { 
  renderStatusDisplay, 
  createStatusItem, 
  createStatusHeader, 
  formatBoolean, 
  formatFeatureStatus 
} from "../../../../src/cli/ui/status.js";
import { createTheme } from "../../../../src/cli/ui/theme.js";

describe("Status Extended", () => {
  describe("renderStatusDisplay", () => {
    it("renders with title and all item types", () => {
      const items = [
        { label: "Success", value: "OK", type: "success" },
        { label: "Warning", value: "CAUTION", type: "warning" },
        { label: "Error", value: "FAILED", type: "error" },
        { label: "Info", value: "INFO", type: "info" },
        { label: "Neutral", value: "PENDING", type: "neutral" },
        { label: "Default", value: "DEFAULT" }, // no type
      ];
      
      const result = renderStatusDisplay({ title: "Test Status", items });
      expect(result).toContain("Test Status");
      expect(result).toContain("Success");
      expect(result).toContain("Warning");
      expect(result).toContain("Error");
      expect(result).toContain("Info");
      expect(result).toContain("Neutral");
      expect(result).toContain("Default");
    });

    it("renders headers correctly", () => {
      const items = [
        { label: "Section 1", value: "", isHeader: true },
        { label: "Item 1", value: "Value 1" },
        { label: "Section 2", value: "", isHeader: true },
        { label: "Item 2", value: "Value 2" },
      ];
      
      const result = renderStatusDisplay({ items });
      expect(result).toContain("Section 1");
      expect(result).toContain("Section 2");
    });

    it("skips items with undefined value", () => {
      const items = [
        { label: "Visible", value: "Yes" },
        { label: "Hidden", value: undefined },
        { label: "Also Visible", value: "Also" },
      ];
      
      const result = renderStatusDisplay({ items });
      expect(result).toContain("Visible");
      expect(result).not.toContain("Hidden");
      expect(result).toContain("Also Visible");
    });

    it("handles compact mode", () => {
      const items = [
        { label: "Item", value: "Value" },
      ];
      
      const result = renderStatusDisplay({ items, compact: true });
      expect(result).toContain("Item");
      expect(result).toContain("Value");
    });

    it("handles empty items array", () => {
      const result = renderStatusDisplay({ items: [] });
      expect(result).toBe("");
    });

    it("handles title with compact mode", () => {
      const result = renderStatusDisplay({ 
        title: "Compact Status", 
        items: [{ label: "A", value: "B" }], 
        compact: true 
      });
      expect(result).toContain("Compact Status");
    });

    it("wraps long lines in non-compact mode", () => {
      const longText = "This is a very long label that should be wrapped";
      const items = [{ label: longText, value: "Value" }];
      
      const result = renderStatusDisplay({ items, compact: false });
      expect(result).toContain(longText);
    });
  });

  describe("createStatusItem", () => {
    it("creates item with default neutral type", () => {
      const item = createStatusItem("Label", "Value");
      expect(item.label).toBe("Label");
      expect(item.value).toBe("Value");
      expect(item.type).toBe("neutral");
      expect(item.isHeader).toBeUndefined();
    });

    it("creates item with specified type", () => {
      const item = createStatusItem("Label", "Value", "success");
      expect(item.type).toBe("success");
    });

    it("handles undefined value", () => {
      const item = createStatusItem("Label", undefined);
      expect(item.value).toBeUndefined();
    });

    it("handles boolean value", () => {
      const item = createStatusItem("Label", true);
      expect(item.value).toBe(true);
    });

    it("handles numeric value", () => {
      const item = createStatusItem("Label", 42);
      expect(item.value).toBe(42);
    });
  });

  describe("createStatusHeader", () => {
    it("creates header item", () => {
      const item = createStatusHeader("Section");
      expect(item.label).toBe("Section");
      expect(item.value).toBe("");
      expect(item.isHeader).toBe(true);
    });
  });

  describe("formatBoolean", () => {
    it("formats true with custom text", () => {
      expect(formatBoolean(true, "Y", "N")).toBe("Y");
    });

    it("formats false with custom text", () => {
      expect(formatBoolean(false, "Y", "N")).toBe("N");
    });

    it("uses default Yes/No", () => {
      expect(formatBoolean(true)).toBe("Yes");
      expect(formatBoolean(false)).toBe("No");
    });
  });

  describe("formatFeatureStatus", () => {
    it("formats available feature", () => {
      const theme = createTheme();
      const result = formatFeatureStatus(true, "Phase 3");
      expect(result).toContain("Available");
      expect(result).toContain(theme.success("Available"));
    });

    it("formats unavailable feature with phase", () => {
      const theme = createTheme();
      const result = formatFeatureStatus(false, "Phase 3");
      expect(result).toContain("Not implemented");
      expect(result).toContain("Phase 3");
    });

    it("formats unavailable feature without phase", () => {
      const theme = createTheme();
      const result = formatFeatureStatus(false);
      expect(result).toContain("Not implemented");
    });
  });
});