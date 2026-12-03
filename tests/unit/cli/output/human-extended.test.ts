import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createHumanOutput, createMinimalOutput } from "../../../../src/cli/output/human.js";

describe("Human Output Extended", () => {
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

  describe("createHumanOutput - edge cases", () => {
    it("calls banner with compact option", () => {
      const output = createHumanOutput();
      output.banner("1.0.0", "/test", true);
      expect(captured.stdout.join("")).toContain("1.0.0");
    });

    it("calls info with options", () => {
      const output = createHumanOutput();
      output.info("test", { details: ["detail line"] });
      expect(captured.stdout.join("")).toContain("test");
    });

    it("calls success with options", () => {
      const output = createHumanOutput();
      output.success("test", { details: ["detail line"] });
      expect(captured.stdout.join("")).toContain("test");
    });

    it("calls warning with options", () => {
      const output = createHumanOutput();
      output.warning("test", { details: ["detail line"] });
      expect(captured.stdout.join("")).toContain("test");
    });

    it("calls error with options", () => {
      const output = createHumanOutput();
      output.error("test", { details: ["detail line"] });
      expect(captured.stderr.join("")).toContain("test");
    });

    it("calls bulletList with different severities", () => {
      const output = createHumanOutput();
      output.bulletList(["item1"], "info");
      output.bulletList(["item2"], "success");
      output.bulletList(["item3"], "warning");
      output.bulletList(["item4"], "error");
      const out = captured.stdout.join("");
      expect(out).toContain("item1");
      expect(out).toContain("item2");
      expect(out).toContain("item3");
      expect(out).toContain("item4");
    });

    it("calls featureStatus with available true", () => {
      const output = createHumanOutput();
      output.featureStatus("Feature", "Available", true);
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("calls featureStatus with available false", () => {
      const output = createHumanOutput();
      output.featureStatus("Feature", "Planned", false);
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("calls emptyState with suggestion", () => {
      const output = createHumanOutput();
      output.emptyState("No items", "Try again");
      expect(captured.stdout.join("")).toContain("No items");
    });

    it("calls emptyState without suggestion", () => {
      const output = createHumanOutput();
      output.emptyState("No items");
      expect(captured.stdout.join("")).toContain("No items");
    });

    it("calls notImplemented with plannedPhase", () => {
      const output = createHumanOutput();
      output.notImplemented("Feature", "Phase 3");
      expect(captured.stdout.join("")).toContain("Feature");
      expect(captured.stdout.join("")).toContain("Phase 3");
    });

    it("calls notImplemented without plannedPhase", () => {
      const output = createHumanOutput();
      output.notImplemented("Feature");
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("calls cancelled with operation", () => {
      const output = createHumanOutput();
      output.cancelled("Operation");
      expect(captured.stdout.join("")).toContain("Operation");
    });

    it("calls cancelled without operation", () => {
      const output = createHumanOutput();
      output.cancelled();
      expect(captured.stdout.join("")).toContain("cancelled");
    });

    it("returns table string", () => {
      const output = createHumanOutput();
      const table = output.table({
        columns: [
          { header: "A", width: 10 },
          { header: "B", width: 10 },
        ],
        rows: [{ A: "1", B: "2" }],
      });
      expect(typeof table).toBe("string");
    });

    it("returns keyValueTable string", () => {
      const output = createHumanOutput();
      const table = output.keyValueTable({ key: "value", another: "entry" });
      expect(typeof table).toBe("string");
    });

    it("calls summary", () => {
      const output = createHumanOutput();
      output.summary({ title: "Test", items: { a: "b" } });
      expect(captured.stdout.join("")).toContain("Test");
    });

    it("returns statusDisplay string", () => {
      const output = createHumanOutput();
      const status = output.statusDisplay({
        title: "Test",
        items: [{ label: "Key", value: "value", type: "success" }],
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
      const bar = output.progressBar(5, 10, { label: "Loading" });
      expect(typeof bar).toBe("string");
    });

    it("creates spinner", () => {
      const output = createHumanOutput();
      const spinner = output.createSpinner({ text: "loading" });
      expect(spinner).toBeDefined();
      expect(typeof spinner.setText).toBe("function");
    });

    it("runs withSpinner successfully", async () => {
      const output = createHumanOutput();
      const result = await output.withSpinner("loading", async () => "done");
      expect(result).toBe("done");
    });

    it("runs withSpinner with error", async () => {
      const output = createHumanOutput();
      await expect(
        output.withSpinner("loading", async () => {
          throw new Error("fail");
        }),
      ).rejects.toThrow("fail");
    });
  });

  describe("createMinimalOutput - edge cases", () => {
    it("calls banner without writing", () => {
      const output = createMinimalOutput();
      output.banner("1.0.0", "/test");
      expect(captured.stdout.join("")).toBe("");
    });

    it("calls compactBanner without writing", () => {
      const output = createMinimalOutput();
      output.compactBanner("1.0.0");
      expect(captured.stdout.join("")).toBe("");
    });

    it("writes plain info to stdout", () => {
      const output = createMinimalOutput();
      output.info("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain success to stdout", () => {
      const output = createMinimalOutput();
      output.success("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain warning to stdout", () => {
      const output = createMinimalOutput();
      output.warning("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain error to stderr", () => {
      const output = createMinimalOutput();
      output.error("test");
      expect(captured.stderr.join("")).toBe("test\n");
    });

    it("writes plain heading to stdout", () => {
      const output = createMinimalOutput();
      output.heading("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain subHeading to stdout", () => {
      const output = createMinimalOutput();
      output.subHeading("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain muted to stdout", () => {
      const output = createMinimalOutput();
      output.muted("test");
      expect(captured.stdout.join("")).toBe("test\n");
    });

    it("writes plain keyValue to stdout", () => {
      const output = createMinimalOutput();
      output.keyValue("key", "value");
      expect(captured.stdout.join("")).toBe("key: value\n");
    });

    it("writes plain bulletList to stdout", () => {
      const output = createMinimalOutput();
      output.bulletList(["item1", "item2"]);
      expect(captured.stdout.join("")).toContain("item1");
      expect(captured.stdout.join("")).toContain("item2");
    });

    it("writes plain featureStatus to stdout", () => {
      const output = createMinimalOutput();
      output.featureStatus("Feature", "Available", true);
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("writes plain emptyState to stdout", () => {
      const output = createMinimalOutput();
      output.emptyState("No items");
      expect(captured.stdout.join("")).toBe("No items\n");
    });

    it("writes plain notImplemented to stdout", () => {
      const output = createMinimalOutput();
      output.notImplemented("Feature", "Phase 3");
      expect(captured.stdout.join("")).toContain("Feature");
      expect(captured.stdout.join("")).toContain("Phase 3");
    });

    it("writes plain notImplemented without phase", () => {
      const output = createMinimalOutput();
      output.notImplemented("Feature");
      expect(captured.stdout.join("")).toContain("Feature");
    });

    it("writes plain cancelled to stdout", () => {
      const output = createMinimalOutput();
      output.cancelled("Operation");
      expect(captured.stdout.join("")).toContain("Operation");
    });

    it("returns table string", () => {
      const output = createMinimalOutput();
      const table = output.table({
        columns: [{ header: "A", width: 10 }],
        rows: [{ A: "1" }],
      });
      expect(typeof table).toBe("string");
    });

    it("returns keyValueTable string", () => {
      const output = createMinimalOutput();
      const table = output.keyValueTable({ key: "value" });
      expect(typeof table).toBe("string");
    });

    it("writes plain summary to stdout", () => {
      const output = createMinimalOutput();
      output.summary({ title: "Test", items: { a: "b" } });
      expect(captured.stdout.join("")).toContain("Test");
    });

    it("returns statusDisplay string with compact", () => {
      const output = createMinimalOutput();
      const status = output.statusDisplay({
        title: "Test",
        items: [{ label: "Key", value: "value", type: "success" }],
      });
      expect(typeof status).toBe("string");
    });

    it("returns statusList string", () => {
      const output = createMinimalOutput();
      const list = output.statusList([{ label: "A", status: "success", detail: "B" }]);
      expect(typeof list).toBe("string");
    });

    it("returns progressBar string", () => {
      const output = createMinimalOutput();
      const bar = output.progressBar(5, 10, { label: "Loading" });
      expect(typeof bar).toBe("string");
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

    it("handles error in withSpinner", async () => {
      const output = createMinimalOutput();
      await expect(
        output.withSpinner("test", async () => {
          throw new Error("fail");
        }),
      ).rejects.toThrow("fail");
    });
  });
});
