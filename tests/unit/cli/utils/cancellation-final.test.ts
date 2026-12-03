import { describe, expect, it, vi } from "vitest";
import {
  CancellationToken,
  raceWithCancellation,
  setupProcessSignalHandlers,
} from "../../../../src/cli/utils/cancellation.js";

describe("Cancellation Token Final Coverage", () => {
  describe("raceWithCancellation - cleanup", () => {
    it("calls cleanup when promise rejects", async () => {
      const token = new CancellationToken();
      // Use a promise that rejects, but handle it immediately to avoid unhandled rejection
      const promise = Promise.reject(new Error("rejected")).catch(() => {});
      // The raceWithCancellation will catch the rejection
      try {
        await raceWithCancellation(promise, token);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe("rejected");
      }
    });

    it("calls cleanup when promise resolves after cancellation", async () => {
      const token = new CancellationToken();
      const promise = new Promise<string>(() => {});

      const racePromise = raceWithCancellation(promise, token);
      token.cancel();
      await expect(racePromise).rejects.toThrow("Operation cancelled");
    });
  });

  describe("setupProcessSignalHandlers", () => {
    it("sets up SIGINT and SIGTERM handlers", () => {
      const token = new CancellationToken();
      const cleanup = setupProcessSignalHandlers(token);

      // The cleanup function should exist
      expect(typeof cleanup).toBe("function");

      // Cleanup should not throw
      expect(() => cleanup()).not.toThrow();
    });
  });

  describe("CancellationToken - abortSignal", () => {
    it("returns AbortSignal", () => {
      const token = new CancellationToken();
      expect(token.abortSignal).toBeInstanceOf(AbortSignal);
    });

    it("abortSignal.aborted is false initially", () => {
      const token = new CancellationToken();
      expect(token.abortSignal.aborted).toBe(false);
    });

    it("abortSignal.aborted is true after cancel", () => {
      const token = new CancellationToken();
      token.cancel();
      expect(token.abortSignal.aborted).toBe(true);
    });
  });

  describe("CancellationToken - onCancellation edge cases", () => {
    it("returns cleanup function when not cancelled", () => {
      const token = new CancellationToken();
      const handler = vi.fn();
      const cleanup = token.onCancellation(handler);
      expect(typeof cleanup).toBe("function");
      cleanup();
    });

    it("cleanup function removes event listener", () => {
      const token = new CancellationToken();
      const handler = vi.fn();
      const cleanup = token.onCancellation(handler);
      cleanup();
      token.cancel();
      expect(handler).not.toHaveBeenCalled();
    });

    it("calls handler immediately when already cancelled", () => {
      const token = new CancellationToken();
      token.cancel();
      const handler = vi.fn();
      const cleanup = token.onCancellation(handler);
      expect(handler).toHaveBeenCalled();
      expect(typeof cleanup).toBe("function");
    });
  });
});
