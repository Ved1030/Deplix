import { describe, expect, it, vi, afterEach } from "vitest";
import {
  CancellationToken,
  createLinkedToken,
  raceWithCancellation,
  isCancellationError,
  getGlobalProcessToken,
  cleanupGlobalProcessToken,
} from "../../../../src/cli/utils/cancellation.js";

describe("Cancellation Token Extended", () => {
  describe("createLinkedToken", () => {
    it("creates token linked to parent signal", () => {
      const parent = new AbortController().signal;
      const token = createLinkedToken(parent);
      expect(token).toBeInstanceOf(CancellationToken);
      expect(token.isCancellationRequested).toBe(false);
    });

    it("cancels token when parent is already aborted", () => {
      const controller = new AbortController();
      controller.abort();
      const token = createLinkedToken(controller.signal);
      expect(token.isCancellationRequested).toBe(true);
    });

    it("cancels token when parent aborts later", () => {
      const controller = new AbortController();
      const token = createLinkedToken(controller.signal);
      expect(token.isCancellationRequested).toBe(false);
      controller.abort();
      expect(token.isCancellationRequested).toBe(true);
    });
  });

  describe("raceWithCancellation", () => {
    it("resolves with promise value when promise settles first", async () => {
      const token = new CancellationToken();
      const promise = Promise.resolve("success");
      const result = await raceWithCancellation(promise, token);
      expect(result).toBe("success");
    });

    it("rejects with cancellation error when token is cancelled first", async () => {
      const token = new CancellationToken();
      const promise = new Promise<string>(() => {}); // Never resolves
      token.cancel();
      await expect(raceWithCancellation(promise, token)).rejects.toThrow("Operation cancelled");
    });

    it("cleans up cancellation listener when promise settles", async () => {
      const token = new CancellationToken();
      const promise = Promise.resolve("success");
      await raceWithCancellation(promise, token);
      // If we cancel after, it shouldn't affect the already settled promise
      token.cancel();
      expect(token.isCancellationRequested).toBe(true);
    });
  });

  describe("getGlobalProcessToken", () => {
    afterEach(() => {
      cleanupGlobalProcessToken();
    });

    it("returns a CancellationToken instance", () => {
      const token = getGlobalProcessToken();
      expect(token).toBeInstanceOf(CancellationToken);
    });

    it("returns the same instance on subsequent calls", () => {
      const token1 = getGlobalProcessToken();
      const token2 = getGlobalProcessToken();
      expect(token1).toBe(token2);
    });

    it("cancels token when process receives SIGINT", () => {
      const token = getGlobalProcessToken();
      expect(token.isCancellationRequested).toBe(false);
      process.emit("SIGINT");
      expect(token.isCancellationRequested).toBe(true);
    });
  });

  describe("cleanupGlobalProcessToken", () => {
    it("removes signal handlers and cancels token", () => {
      const token = getGlobalProcessToken();
      cleanupGlobalProcessToken();
      // After cleanup, token should be cancelled
      expect(token.isCancellationRequested).toBe(true);
      // Subsequent calls should create a new token
      const newToken = getGlobalProcessToken();
      expect(newToken).not.toBe(token);
    });
  });

  describe("isCancellationError extended", () => {
    it("returns true for error with code ERR_CANCELLED", () => {
      const error = new Error("Cancelled") as Error & { code: string };
      error.code = "ERR_CANCELLED";
      expect(isCancellationError(error)).toBe(true);
    });

    it("returns false for error with different code", () => {
      const error = new Error("Other error") as Error & { code: string };
      error.code = "OTHER_CODE";
      expect(isCancellationError(error)).toBe(false);
    });
  });

  describe("CancellationToken edge cases", () => {
    it("handles multiple cancel calls", () => {
      const token = new CancellationToken();
      token.cancel();
      token.cancel(); // Second call should not throw
      expect(token.isCancellationRequested).toBe(true);
    });

    it("throwIfCancelled throws when cancelled", () => {
      const token = new CancellationToken();
      token.cancel();
      expect(() => token.throwIfCancelled()).toThrow("Operation cancelled");
    });

    it("abortSignal is AbortSignal instance", () => {
      const token = new CancellationToken();
      expect(token.abortSignal).toBeInstanceOf(AbortSignal);
    });

    it("onCancellation returns cleanup function", () => {
      const token = new CancellationToken();
      const handler = vi.fn();
      const cleanup = token.onCancellation(handler);
      expect(typeof cleanup).toBe("function");
      cleanup(); // Should not throw
    });

    it("onCancellation calls handler immediately if already cancelled", () => {
      const token = new CancellationToken();
      token.cancel();
      const handler = vi.fn();
      const cleanup = token.onCancellation(handler);
      expect(handler).toHaveBeenCalled();
      expect(typeof cleanup).toBe("function");
    });
  });
});
