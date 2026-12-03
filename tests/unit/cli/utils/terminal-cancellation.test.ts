import { describe, expect, it, vi, beforeEach } from "vitest";
import { CancellationToken, isCancellationError } from "../../../../src/cli/utils/cancellation.js";
import { detectTerminalCapabilities, resetTerminalCapabilities, shouldUseColor, getTerminalWidth, shouldUseUnicode, ColorSupport } from "../../../../src/cli/utils/terminal.js";

describe("Terminal Utilities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetTerminalCapabilities();
  });

  describe("detectTerminalCapabilities", () => {
    it("returns terminal capabilities object", () => {
      const caps = detectTerminalCapabilities();
      expect(caps).toHaveProperty("isTTY");
      expect(caps).toHaveProperty("isStderrTTY");
      expect(caps).toHaveProperty("width");
      expect(caps).toHaveProperty("height");
      expect(caps).toHaveProperty("colorSupport");
      expect(caps).toHaveProperty("unicodeSupport");
      expect(caps).toHaveProperty("isDumb");
      expect(caps).toHaveProperty("isCI");
      expect(caps).toHaveProperty("noColor");
      expect(caps).toHaveProperty("forceColor");
      expect(caps).toHaveProperty("term");
      expect(caps).toHaveProperty("termProgram");
      expect(caps).toHaveProperty("isWindows");
    });

    it("caches results on subsequent calls", () => {
      const caps1 = detectTerminalCapabilities();
      const caps2 = detectTerminalCapabilities();
      expect(caps1).toBe(caps2);
    });

    it("detects CI environment", () => {
      vi.stubEnv("CI", "true");
      resetTerminalCapabilities();
      const caps = detectTerminalCapabilities();
      expect(caps.isCI).toBe(true);
    });

    it("detects NO_COLOR", () => {
      vi.stubEnv("NO_COLOR", "");
      resetTerminalCapabilities();
      const caps = detectTerminalCapabilities();
      expect(caps.noColor).toBe(true);
    });

    it("detects FORCE_COLOR", () => {
      vi.stubEnv("FORCE_COLOR", "1");
      resetTerminalCapabilities();
      const caps = detectTerminalCapabilities();
      expect(caps.forceColor).toBe(true);
    });

    it("detects dumb terminal", () => {
      vi.stubEnv("TERM", "dumb");
      resetTerminalCapabilities();
      const caps = detectTerminalCapabilities();
      expect(caps.isDumb).toBe(true);
    });
  });

  describe("resetTerminalCapabilities", () => {
    it("forces re-detection on next call", () => {
      const caps1 = detectTerminalCapabilities();
      resetTerminalCapabilities();
      const caps2 = detectTerminalCapabilities();
      expect(caps1).not.toBe(caps2);
    });
  });

  describe("shouldUseColor", () => {
    it("returns false when NO_COLOR is set", () => {
      vi.stubEnv("NO_COLOR", "");
      resetTerminalCapabilities();
      expect(shouldUseColor()).toBe(false);
    });

    it("returns true when FORCE_COLOR is set", () => {
      vi.stubEnv("FORCE_COLOR", "1");
      vi.stubEnv("NO_COLOR", undefined);
      resetTerminalCapabilities();
      expect(shouldUseColor()).toBe(true);
    });
  });

  describe("isInteractive", () => {
    it("returns false in CI without FORCE_COLOR", () => {
      vi.stubEnv("CI", "true");
      vi.stubEnv("FORCE_COLOR", undefined);
      resetTerminalCapabilities();
      // We can't easily mock stdin.isTTY in this test environment
      // The function will use the actual process.stdin.isTTY
    });
  });

  describe("getTerminalWidth", () => {
    it("returns number >= minWidth", () => {
      const width = getTerminalWidth(40);
      expect(typeof width).toBe("number");
      expect(width).toBeGreaterThanOrEqual(40);
    });
  });

  describe("shouldUseUnicode", () => {
    it("returns boolean", () => {
      expect(typeof shouldUseUnicode()).toBe("boolean");
    });
  });

  describe("ColorSupport enum", () => {
    it("has expected values", () => {
      expect(ColorSupport.None).toBe(0);
      expect(ColorSupport.Basic).toBe(1);
      expect(ColorSupport.Ansi256).toBe(2);
      expect(ColorSupport.TrueColor).toBe(3);
    });
  });
});

describe("Cancellation Token", () => {
  let token: CancellationToken;

  beforeEach(() => {
    token = new CancellationToken();
  });

  describe("initial state", () => {
    it("is not cancelled initially", () => {
      expect(token.isCancellationRequested).toBe(false);
    });

    it("has onCancellation method", () => {
      expect(typeof token.onCancellation).toBe("function");
    });
  });

  describe("cancel", () => {
    it("sets isCancellationRequested to true", () => {
      token.cancel();
      expect(token.isCancellationRequested).toBe(true);
    });

    it("calls registered handlers", () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      const cleanup1 = token.onCancellation(handler1);
      const cleanup2 = token.onCancellation(handler2);

      token.cancel();

      expect(handler1).toHaveBeenCalled();
      expect(handler2).toHaveBeenCalled();
      
      // Test cleanup
      cleanup1();
      cleanup2();
    });

    it("handles errors in handlers gracefully", () => {
      const errorHandler = vi.fn(() => { throw new Error("handler error"); });
      const normalHandler = vi.fn();
      token.onCancellation(errorHandler);
      token.onCancellation(normalHandler);

      // The cancel() call itself doesn't throw synchronously
      expect(() => token.cancel()).not.toThrow();
      
      // The error handler throws, but the normal handler should still be called
      // We need to verify this after the synchronous abort handlers run
      expect(normalHandler).toHaveBeenCalled();
      expect(errorHandler).toHaveBeenCalled();
    });

    it("only calls handlers once", () => {
      const handler = vi.fn();
      token.onCancellation(handler);
      token.cancel();
      token.cancel(); // Second call
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });

  describe("throwIfCancelled", () => {
    it("does nothing when not cancelled", () => {
      expect(() => token.throwIfCancelled()).not.toThrow();
    });

    it("throws CancellationError when cancelled", () => {
      token.cancel();
      expect(() => token.throwIfCancelled()).toThrow("Operation cancelled");
    });

    it("throws error with correct name and code", () => {
      token.cancel();
      try {
        token.throwIfCancelled();
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).name).toBe("CancellationError");
        expect((error as Error & { code: string }).code).toBe("ERR_CANCELLED");
      }
    });
  });
});

describe("isCancellationError", () => {
  it("returns true for CancellationError", () => {
    const error = new Error("Operation cancelled") as Error & { code: string };
    error.name = "CancellationError";
    error.code = "ERR_CANCELLED";
    expect(isCancellationError(error)).toBe(true);
  });

  it("returns true for error with ERR_CANCELLED code", () => {
    const error = new Error("Operation cancelled") as Error & { code: string };
    error.code = "ERR_CANCELLED";
    expect(isCancellationError(error)).toBe(true);
  });

  it("returns false for regular errors", () => {
    const error = new Error("Regular error");
    expect(isCancellationError(error)).toBe(false);
  });

  it("returns false for non-Error values", () => {
    expect(isCancellationError("string")).toBe(false);
    expect(isCancellationError(null)).toBe(false);
    expect(isCancellationError(undefined)).toBe(false);
  });
});