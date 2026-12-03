import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createHumanOutput, createMinimalOutput } from "../../../../src/cli/output/human.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";
import { renderBanner, renderCompactBanner } from "../../../../src/cli/ui/banner.js";
import { createTable, createKeyValueTable } from "../../../../src/cli/ui/table.js";
import { renderSummary } from "../../../../src/cli/ui/summary.js";
import { renderStatusDisplay } from "../../../../src/cli/ui/status.js";
import { renderStatusList } from "../../../../src/cli/ui/summary.js";
import { renderProgressBar } from "../../../../src/cli/ui/summary.js";
import { createSpinner, withSpinner } from "../../../../src/cli/ui/spinner.js";
import { info, success, warning, error, heading, subHeading, muted, keyValue, bulletList, featureStatus, emptyState, notImplemented, cancelled } from "../../../../src/cli/ui/messages.js";

describe("Human Output", () => {
  const captured: { stdout: string[]; stderr: string[] } = { stdout: [], stderr: [] };

  beforeEach(() => {
    captured.stdout = [];
    captured.stderr = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      captured.stdout.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      captured.stderr.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("createHumanOutput", () => {
    it("returns all required methods", () => {
      const output = createHumanOutput();

      expect(typeof output.banner).toBe("function");
      expect(typeof output.compactBanner).toBe("function");
      expect(typeof output.info).toBe("function");
      expect(typeof output.success).toBe("function");
      expect(typeof output.warning).toBe("function");
      expect(typeof output.error).toBe("function");
      expect(typeof output.heading).toBe("function");
      expect(typeof output.subHeading).toBe("function");
      expect(typeof output.muted).toBe("function");
      expect(typeof output.keyValue).toBe("function");
      expect(typeof output.bulletList).toBe("function");
      expect(typeof output.featureStatus).toBe("function");
      expect(typeof output.emptyState).toBe("function");
      expect(typeof output.notImplemented).toBe("function");
      expect(typeof output.cancelled).toBe("function");
      expect(typeof output.table).toBe("function");
      expect(typeof output.keyValueTable).toBe("function");
      expect(typeof output.summary).toBe("function");
      expect(typeof output.statusDisplay).toBe("function");
      expect(typeof output.statusList).toBe("function");
      expect(typeof output.progressBar).toBe("function");
      expect(typeof output.createSpinner).toBe("function");
      expect(typeof output.withSpinner).toBe("function");
    });

    it("writes banner to stdout", () => {
      const output = createHumanOutput();
      output.banner("1.0.0", "/test/project");
      expect(captured.stdout.join("")).toContain("1.0.0");
    });

    it("writes compact banner to stdout", () => {
      const output = createHumanOutput();
      output.compactBanner("1.0.0");
      expect(captured.stdout.join("")).toContain("1.0.0");
    });

    it("writes info to stdout", () => {
      const output = createHumanOutput();
      output.info("test info");
      expect(captured.stdout.join("")).toContain("test info");
    });

    it("writes success to stdout", () => {
      const output = createHumanOutput();
      output.success("test success");
      expect(captured.stdout.join("")).toContain("test success");
    });

    it("writes warning to stdout", () => {
      const output = createHumanOutput();
      output.warning("test warning");
      expect(captured.stdout.join("")).toContain("test warning");
    });

    it("writes error to stderr", () => {
      const output = createHumanOutput();
      output.error("test error");
      expect(captured.stderr.join("")).toContain("test error");
    });

    it("writes heading to stdout", () => {
      const output = createHumanOutput();
      output.heading("Test Heading");
      expect(captured.stdout.join("")).toContain("Test Heading");
    });

    it("writes subHeading to stdout", () => {
      const output = createHumanOutput();
      output.subHeading("Test Subheading");
      expect(captured.stdout.join("")).toContain("Test Subheading");
    });

    it("writes muted to stdout", () => {
      const output = createHumanOutput();
      output.muted("test muted");
      expect(captured.stdout.join("")).toContain("test muted");
    });

    it("writes keyValue to stdout", () => {
      const output = createHumanOutput();
      output.keyValue("key", "value");
      expect(captured.stdout.join("")).toContain("key");
      expect(captured.stdout.join("")).toContain("value");
    });

    it("writes bulletList to stdout", () => {
      const output = createHumanOutput();
      output.bulletList(["item1", "item2"]);
      expect(captured.stdout.join("")).toContain("item1");
      expect(captured.stdout.join("")).toContain("item2");
    });

    it("writes featureStatus to stdout", () => {
      const output = createHumanOutput();
      output.featureStatus("Feature", "Available", true);
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("writes emptyState to stdout", () => {
      const output = createHumanOutput();
      output.emptyState("No items");
      expect(captured.stdout.join("")).toContain("No items");
    });

    it("writes notImplemented to stdout", () => {
      const output = createHumanOutput();
      output.notImplemented("Feature", "Phase 3");
      expect(captured.stdout.join("")).toContain("Feature");
      expect(captured.stdout.join("")).toContain("Phase 3");
    });

    it("writes cancelled to stdout", () => {
      const output = createHumanOutput();
      output.cancelled("Operation");
      expect(captured.stdout.join("")).toContain("Operation");
    });

    it("returns table string", () => {
      const output = createHumanOutput();
      const table = output.table({ 
        headers: ["A", "B"], 
        rows: [["1", "2"]],
        columns: [
          { header: "A", width: 10 },
          { header: "B", width: 10 },
        ]
      });
      expect(typeof table).toBe("string");
    });

    it("returns keyValueTable string", () => {
      const output = createHumanOutput();
      const table = output.keyValueTable({ key: "value" });
      expect(typeof table).toBe("string");
    });

    it("writes summary to stdout", () => {
      const output = createHumanOutput();
      output.summary({ title: "Test", items: { a: "b" } });
      expect(captured.stdout.join("")).toContain("Test");
    });

    it("returns statusDisplay string", () => {
      const output = createHumanOutput();
      const status = output.statusDisplay({ 
        title: "Test", 
        items: [
          { label: "Key", value: "value", type: "success" }
        ] 
      });
      expect(typeof status).toBe("string");
    });

    it("returns statusList string", () => {
      const output = createHumanOutput();
      const list = output.statusList([{ label: "A", status: "success", detail: "B" }]);
      expect(typeof list).toBe("string");
    });

    it("returns progressBar string", () => {
      const output = createHumanOutput();
      const bar = output.progressBar(5, 10);
      expect(typeof bar).toBe("string");
    });

    it("creates spinner", () => {
      const output = createHumanOutput();
      const spinner = output.createSpinner({ text: "loading" });
      expect(spinner).toBeDefined();
    });

    it("runs withSpinner", async () => {
      const output = createHumanOutput();
      const result = await output.withSpinner("loading", async () => "done");
      expect(result).toBe("done");
    });
  });

  describe("createMinimalOutput", () => {
    it("returns minimal output with no-op methods", () => {
      const output = createMinimalOutput();

      expect(typeof output.banner).toBe("function");
      expect(typeof output.compactBanner).toBe("function");
      expect(typeof output.info).toBe("function");
      expect(typeof output.success).toBe("function");
      expect(typeof output.warning).toBe("function");
      expect(typeof output.error).toBe("function");
      expect(typeof output.heading).toBe("function");
      expect(typeof output.subHeading).toBe("function");
      expect(typeof output.muted).toBe("function");
      expect(typeof output.keyValue).toBe("function");
      expect(typeof output.bulletList).toBe("function");
      expect(typeof output.featureStatus).toBe("function");
      expect(typeof output.emptyState).toBe("function");
      expect(typeof output.notImplemented).toBe("function");
      expect(typeof output.cancelled).toBe("function");
      expect(typeof output.table).toBe("function");
      expect(typeof output.keyValueTable).toBe("function");
      expect(typeof output.summary).toBe("function");
      expect(typeof output.statusDisplay).toBe("function");
      expect(typeof output.statusList).toBe("function");
      expect(typeof output.progressBar).toBe("function");
      expect(typeof output.createSpinner).toBe("function");
      expect(typeof output.withSpinner).toBe("function");
    });

    it("does not write banner", () => {
      const output = createMinimalOutput();
      output.banner("1.0.0", "/test");
      expect(captured.stdout.join("")).toBe("");
    });

    it("writes plain info to stdout", () => {
      const output = createMinimalOutput();
      output.info("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("creates no-op spinner", () => {
      const output = createMinimalOutput();
      const spinner = output.createSpinner({ text: "test" });
      expect(spinner.setText).toBeDefined();
      expect(spinner.succeed).toBeDefined();
      expect(spinner.stop).toBeDefined();
    });

    it("runs operation directly with withSpinner", async () => {
      const output = createMinimalOutput();
      const result = await output.withSpinner("test", async () => "result");
      expect(result).toBe("result");
    });
  });
});