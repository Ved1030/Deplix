import { describe, expect, it, vi } from "vitest";
import { createSpinner, withSpinner } from "../../../../src/cli/ui/spinner.js";

vi.mock("ora", () => ({
  default: vi.fn(() => ({
    start: vi.fn(),
    succeed: vi.fn(),
    fail: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    stop: vi.fn(),
    text: "",
  })),
}));

describe("Spinner", () => {
  describe("createSpinner", () => {
    it("creates spinner with text", () => {
      const spinner = createSpinner({ text: "loading" });
      expect(spinner).toBeDefined();
      expect(typeof spinner.setText).toBe("function");
      expect(typeof spinner.succeed).toBe("function");
      expect(typeof spinner.fail).toBe("function");
      expect(typeof spinner.warn).toBe("function");
      expect(typeof spinner.info).toBe("function");
      expect(typeof spinner.stop).toBe("function");
      expect(typeof spinner.cancel).toBe("function");
      expect(spinner.ora).toBeDefined();
    });

    it("creates spinner with default text", () => {
      const spinner = createSpinner({ text: "" });
      expect(spinner).toBeDefined();
    });
  });

  describe("withSpinner", () => {
    it("runs operation and returns result", async () => {
      const result = await withSpinner("loading", async () => "done");
      expect(result).toBe("done");
    });

    it("handles successful operation", async () => {
      const result = await withSpinner("loading", async () => {
        await Promise.resolve();
        return "success";
      });
      expect(result).toBe("success");
    });

    it("handles error in operation", async () => {
      await expect(
        withSpinner("loading", async () => {
          throw new Error("operation failed");
        }),
      ).rejects.toThrow("operation failed");
    });

    it("handles rejected promise", async () => {
      await expect(
        withSpinner("loading", async () => {
          await Promise.reject(new Error("rejected"));
        }),
      ).rejects.toThrow("rejected");
    });

    it("works without cancellation token", async () => {
      const result = await withSpinner("loading", async () => "no token");
      expect(result).toBe("no token");
    });
  });
});
