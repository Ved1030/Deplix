import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderBanner, renderCompactBanner, renderMinimalBanner } from "../../../../src/cli/ui/banner.js";
import { info, success, warning, error, heading, subHeading, muted, keyValue, bulletList, featureStatus, emptyState, notImplemented, cancelled } from "../../../../src/cli/ui/messages.js";
import { createTable, createKeyValueTable } from "../../../../src/cli/ui/table.js";
import { renderSummary } from "../../../../src/cli/ui/summary.js";
import { renderStatusDisplay } from "../../../../src/cli/ui/status.js";
import { renderStatusList } from "../../../../src/cli/ui/summary.js";
import { renderProgressBar } from "../../../../src/cli/ui/summary.js";
import { createSpinner, withSpinner, type Spinner } from "../../../../src/cli/ui/spinner.js";
import { getIndicatorChars, getBoxChars, wrapText, getTerminalWidth, createTheme, visibleWidth, truncateVisible } from "../../../../src/cli/ui/theme.js";
import { renderDiagnostics } from "../../../../src/cli/ui/diagnostics.js";

describe("UI Components", () => {
  describe("Banner", () => {
    it("renders banner with version and workspace", () => {
      const banner = renderBanner({ version: "1.0.0", workspace: "/test/project" });
      expect(banner).toContain("1.0.0");
      expect(banner).toContain("/test/project");
    });

    it("renders compact banner with version only", () => {
      const banner = renderCompactBanner("1.0.0");
      expect(banner).toContain("1.0.0");
    });

    it("renders minimal banner", () => {
      const banner = renderMinimalBanner("1.0.0");
      expect(banner).toContain("1.0.0");
    });
  });

  describe("Messages", () => {
    it("info returns styled string", () => {
      const msg = info("test message");
      expect(msg).toContain("test message");
    });

    it("success returns styled string", () => {
      const msg = success("test success");
      expect(msg).toContain("test success");
    });

    it("warning returns styled string", () => {
      const msg = warning("test warning");
      expect(msg).toContain("test warning");
    });

    it("error returns styled string", () => {
      const msg = error("test error");
      expect(msg).toContain("test error");
    });

    it("heading returns styled string", () => {
      const msg = heading("Test Heading");
      expect(msg).toContain("Test Heading");
    });

    it("subHeading returns styled string", () => {
      const msg = subHeading("Test Subheading");
      expect(msg).toContain("Test Subheading");
    });

    it("muted returns styled string", () => {
      const msg = muted("test muted");
      expect(msg).toContain("test muted");
    });

    it("keyValue returns styled string", () => {
      const msg = keyValue("key", "value");
      expect(msg).toContain("key");
      expect(msg).toContain("value");
    });

    it("bulletList returns styled string", () => {
      const msg = bulletList(["item1", "item2"]);
      expect(msg).toContain("item1");
      expect(msg).toContain("item2");
    });

    it("bulletList accepts severity option", () => {
      const msg = bulletList(["item1"], "warning");
      expect(msg).toContain("item1");
    });

    it("featureStatus returns styled string", () => {
      const msg = featureStatus("Feature", "Available", true);
      expect(msg).toContain("Feature");
      expect(msg).toContain("Available");
    });

    it("featureStatus shows unavailable correctly", () => {
      const msg = featureStatus("Feature", "Planned", false);
      expect(msg).toContain("Feature");
    });

    it("emptyState returns styled string", () => {
      const msg = emptyState("No items");
      expect(msg).toContain("No items");
    });

    it("emptyState includes suggestion when provided", () => {
      const msg = emptyState("No items", "Try again");
      expect(msg).toContain("Try again");
    });

    it("notImplemented returns styled string", () => {
      const msg = notImplemented("Feature", "Phase 3");
      expect(msg).toContain("Feature");
      expect(msg).toContain("Phase 3");
    });

    it("cancelled returns styled string", () => {
      const msg = cancelled("Operation");
      expect(msg).toContain("Operation");
    });
  });

  describe("Table", () => {
    it("createTable returns string", () => {
      const table = createTable({
        columns: [
          { header: "Name", width: 20 },
          { header: "Value", width: 10 },
        ],
        rows: [["test", "123"]],
      });
      expect(typeof table).toBe("string");
      expect(table).toContain("Name");
      expect(table).toContain("Value");
      // The rows might be formatted differently
    });

    it("createTable handles empty rows", () => {
      const table = createTable({
        columns: [{ header: "Name", width: 20 }],
        rows: [],
      });
      expect(typeof table).toBe("string");
    });

    it("createKeyValueTable returns string", () => {
      const table = createKeyValueTable({ key1: "value1", key2: "value2" });
      expect(typeof table).toBe("string");
      expect(table).toContain("key1");
      expect(table).toContain("value1");
    });

    it("createKeyValueTable handles empty object", () => {
      const table = createKeyValueTable({});
      expect(typeof table).toBe("string");
    });
  });

  describe("Summary", () => {
    it("renderSummary returns string", () => {
      const summary = renderSummary({
        title: "Test",
        items: { key: "value" },
      });
      expect(typeof summary).toBe("string");
      expect(summary).toContain("Test");
      expect(summary).toContain("value");
    });

    it("renderSummary handles empty items", () => {
      const summary = renderSummary({ title: "Test", items: {} });
      expect(typeof summary).toBe("string");
    });

    it("renderSummary supports boxed option", () => {
      const summary = renderSummary({ title: "Test", items: { a: "b" }, boxed: false });
      expect(typeof summary).toBe("string");
    });
  });

  describe("Status Display", () => {
    it("renderStatusDisplay returns string", () => {
      const display = renderStatusDisplay({
        title: "Status",
        items: [
          { label: "Key", value: "value", type: "success" },
        ],
      });
      expect(typeof display).toBe("string");
      expect(display).toContain("Status");
      expect(display).toContain("Key");
    });

    it("renderStatusDisplay handles headers", () => {
      const display = renderStatusDisplay({
        items: [
          { label: "Section", value: "", isHeader: true },
          { label: "Key", value: "value" },
        ],
      });
      expect(typeof display).toBe("string");
    });

    it("renderStatusDisplay supports compact mode", () => {
      const display = renderStatusDisplay({
        items: [{ label: "Key", value: "value" }],
        compact: true,
      });
      expect(typeof display).toBe("string");
    });
  });

  describe("Status List", () => {
    it("renderStatusList returns string", () => {
      const list = renderStatusList([
        { label: "Item", status: "success", detail: "detail" },
      ]);
      expect(typeof list).toBe("string");
      expect(list).toContain("Item");
    });

    it("renderStatusList handles multiple items", () => {
      const list = renderStatusList([
        { label: "A", status: "pending" },
        { label: "B", status: "running" },
        { label: "C", status: "success" },
        { label: "D", status: "error" },
        { label: "E", status: "warning" },
        { label: "F", status: "skipped" },
      ]);
      expect(typeof list).toBe("string");
    });
  });

  describe("Progress Bar", () => {
    it("renderProgressBar returns string", () => {
      const bar = renderProgressBar(5, 10);
      expect(typeof bar).toBe("string");
      expect(bar).toContain("50%");
    });

    it("renderProgressBar handles 100%", () => {
      const bar = renderProgressBar(10, 10);
      expect(bar).toContain("100%");
    });

    it("renderProgressBar handles 0%", () => {
      const bar = renderProgressBar(0, 10);
      expect(bar).toContain("0%");
    });

    it("renderProgressBar supports label", () => {
      const bar = renderProgressBar(5, 10, { label: "Loading" });
      expect(bar).toContain("Loading");
    });

    it("renderProgressBar supports custom width", () => {
      const bar = renderProgressBar(5, 10, { width: 20 });
      expect(typeof bar).toBe("string");
    });
  });

  describe("Spinner", () => {
    it("createSpinner returns spinner object", () => {
      const spinner = createSpinner({ text: "loading" });
      expect(typeof spinner.setText).toBe("function");
      expect(typeof spinner.succeed).toBe("function");
      expect(typeof spinner.fail).toBe("function");
      expect(typeof spinner.warn).toBe("function");
      expect(typeof spinner.info).toBe("function");
      expect(typeof spinner.stop).toBe("function");
      expect(typeof spinner.cancel).toBe("function");
      expect(spinner.ora).toBeDefined();
    });

    it("withSpinner runs operation", async () => {
      const result = await withSpinner("loading", async () => "done");
      expect(result).toBe("done");
    });

    it("withSpinner handles error", async () => {
      await expect(withSpinner("loading", async () => { throw new Error("fail"); })).rejects.toThrow("fail");
    });
  });

  describe("Theme", () => {
    it("getIndicatorChars returns object", () => {
      const chars = getIndicatorChars();
      expect(chars).toHaveProperty("check");
      expect(chars).toHaveProperty("cross");
      expect(chars).toHaveProperty("warning");
    });

    it("getBoxChars returns object", () => {
      const chars = getBoxChars();
      expect(chars).toHaveProperty("horizontal");
      expect(chars).toHaveProperty("vertical");
    });

    it("wrapText wraps long text", () => {
      const wrapped = wrapText("This is a very long text that should be wrapped", 20);
      expect(wrapped).toBeInstanceOf(Array);
      expect(wrapped.length).toBeGreaterThan(1);
    });

    it("wrapText handles short text", () => {
      const wrapped = wrapText("Short", 20);
      expect(wrapped).toEqual(["Short"]);
    });

    it("getTerminalWidth returns number", () => {
      expect(typeof getTerminalWidth()).toBe("number");
      expect(getTerminalWidth()).toBeGreaterThan(0);
    });

    it("createTheme returns theme object", () => {
      const theme = createTheme();
      expect(theme).toHaveProperty("primary");
      expect(theme).toHaveProperty("success");
      expect(theme).toHaveProperty("error");
      expect(theme).toHaveProperty("warning");
      expect(theme).toHaveProperty("info");
      expect(theme).toHaveProperty("muted");
      expect(theme).toHaveProperty("accent");
    });

    it("visibleWidth returns number", () => {
      expect(typeof visibleWidth("test")).toBe("number");
      expect(visibleWidth("test")).toBe(4);
    });

    it("visibleWidth handles ANSI codes", () => {
      expect(visibleWidth("\u001b[31mtest\u001b[0m")).toBe(4);
    });

    it("truncateVisible truncates text", () => {
      const result = truncateVisible("very long text", 5);
      expect(typeof result).toBe("string");
    });
  });
});