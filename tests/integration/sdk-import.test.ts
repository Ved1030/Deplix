import { describe, expect, it, vi } from "vitest";

describe("SDK import side effects", () => {
  it("imports without printing, launching a CLI or failing", async () => {
    const signalListeners = [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")];
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const stdout: string[] = [];
    const stderr: string[] = [];

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      stdout.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stdout.write);

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      stderr.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    }) as typeof process.stderr.write);

    try {
      const sdk = await import("../../src/index.js");

      expect(typeof sdk.Deplix).toBe("function");
      expect(stdout).toEqual([]);
      expect(stderr).toEqual([]);
      expect([process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")]).toEqual(
        signalListeners,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });
});
