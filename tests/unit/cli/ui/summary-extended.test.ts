import { describe, expect, it } from "vitest";
import { 
  renderSummary, 
  renderStatusList, 
  renderProgressBar,
  renderStatus 
} from "../../../../src/cli/ui/summary.js";

type StatusType = "pending" | "running" | "success" | "warning" | "error" | "skipped";

describe("Summary Extended", () => {
  describe("renderSummary", () => {
    it("renders boxed summary with title and items", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { key1: "value1", key2: "value2" },
        boxed: true 
      });
      expect(result).toContain("Test");
      expect(result).toContain("key1");
      expect(result).toContain("value1");
    });

    it("renders non-boxed summary", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { key1: "value1" },
        boxed: false 
      });
      expect(result).toContain("Test");
      expect(result).toContain("key1");
      expect(result).not.toContain("┌");
    });

    it("skips undefined values", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { key1: "value1", key2: undefined, key3: "value3" } 
      });
      expect(result).toContain("key1");
      expect(result).not.toContain("key2");
      expect(result).toContain("key3");
    });

    it("uses custom formatValue function", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { key1: "value1" },
        formatValue: (v) => `CUSTOM_${v}`
      });
      expect(result).toContain("CUSTOM_value1");
    });

    it("handles numeric values", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { count: 42 } 
      });
      expect(result).toContain("42");
    });

    it("handles boolean values", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: { enabled: true, disabled: false } 
      });
      expect(result).toContain("true");
      expect(result).toContain("false");
    });

    it("handles empty items", () => {
      const result = renderSummary({ 
        title: "Test", 
        items: {} 
      });
      expect(result).toContain("Test");
    });

    it("wraps long lines in boxed mode", () => {
      const longValue = "This is a very long value that should be wrapped in the boxed layout";
      const result = renderSummary({ 
        title: "Test", 
        items: { key: longValue },
        boxed: true 
      });
      expect(result).toContain(longValue.slice(0, 50));
    });
  });

  describe("renderStatusList", () => {
    it("renders all status types", () => {
      const statuses = [
        { label: "Pending", status: "pending" as StatusType },
        { label: "Running", status: "running" as StatusType },
        { label: "Success", status: "success" as StatusType },
        { label: "Warning", status: "warning" as StatusType },
        { label: "Error", status: "error" as StatusType },
        { label: "Skipped", status: "skipped" as StatusType },
      ];
      
      const result = renderStatusList(statuses);
      expect(result).toContain("Pending");
      expect(result).toContain("Running");
      expect(result).toContain("Success");
      expect(result).toContain("Warning");
      expect(result).toContain("Error");
      expect(result).toContain("Skipped");
    });

    it("includes detail text when provided", () => {
      const statuses = [
        { label: "Task", status: "success" as StatusType, detail: "completed" },
      ];
      
      const result = renderStatusList(statuses);
      expect(result).toContain("completed");
    });

    it("shows spinner for running status when showSpinner=true", () => {
      const statuses = [
        { label: "Task", status: "running" as StatusType, showSpinner: true },
      ];
      
      const result = renderStatusList(statuses);
      expect(result).toContain("Task");
    });

    it("handles empty array", () => {
      const result = renderStatusList([]);
      expect(result).toBe("");
    });
  });

  describe("renderProgressBar", () => {
    it("renders progress bar at 0%", () => {
      const result = renderProgressBar(0, 10);
      expect(result).toContain("0%");
      expect(result).toContain("[");
      expect(result).toContain("]");
    });

    it("renders progress bar at 50%", () => {
      const result = renderProgressBar(5, 10);
      expect(result).toContain("50%");
    });

    it("renders progress bar at 100%", () => {
      const result = renderProgressBar(10, 10);
      expect(result).toContain("100%");
    });

    it("handles current > total (clamps to 100%)", () => {
      const result = renderProgressBar(15, 10);
      expect(result).toContain("100%");
    });

    it("renders with custom width", () => {
      const result = renderProgressBar(5, 10, { width: 20 });
      expect(result.length).toBeGreaterThan(20);
    });

    it("renders with label", () => {
      const result = renderProgressBar(5, 10, { label: "Loading" });
      expect(result).toContain("Loading");
    });

    it("renders without percentage", () => {
      const result = renderProgressBar(5, 10, { showPercentage: false });
      expect(result).not.toContain("%");
    });

    it("handles total = 0", () => {
      const result = renderProgressBar(0, 0);
      expect(result).toContain("0%");
    });
  });

  describe("renderStatus", () => {
    it("renders pending status", () => {
      const result = renderStatus({ label: "Task", status: "pending" });
      expect(result).toContain("Task");
    });

    it("renders running status", () => {
      const result = renderStatus({ label: "Task", status: "running" });
      expect(result).toContain("Task");
    });

    it("renders success status", () => {
      const result = renderStatus({ label: "Task", status: "success" });
      expect(result).toContain("Task");
    });

    it("renders warning status", () => {
      const result = renderStatus({ label: "Task", status: "warning" });
      expect(result).toContain("Task");
    });

    it("renders error status", () => {
      const result = renderStatus({ label: "Task", status: "error" });
      expect(result).toContain("Task");
    });

    it("renders skipped status", () => {
      const result = renderStatus({ label: "Task", status: "skipped" });
      expect(result).toContain("Task");
    });

    it("includes detail text", () => {
      const result = renderStatus({ label: "Task", status: "success", detail: "done" });
      expect(result).toContain("done");
    });
  });
});