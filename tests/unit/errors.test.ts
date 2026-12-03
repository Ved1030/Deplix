import { describe, expect, it } from "vitest";
import {
  DeplixError,
  FeatureNotImplementedError,
  FilesystemError,
  InvalidConfigurationError,
  InvalidInputError,
  InvalidProjectPathError,
  PermissionDeniedError,
  UnsupportedFeatureError,
  isDeplixError,
  toErrorInfo,
} from "../../src/errors/index.js";

describe("DeplixError", () => {
  it("exposes a machine-readable code and name", () => {
    const error = new DeplixError("something failed", { code: "FILESYSTEM_ERROR" });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("DeplixError");
    expect(error.code).toBe("FILESYSTEM_ERROR");
    expect(error.message).toBe("something failed");
  });

  it("preserves error causes and details", () => {
    const cause = new Error("root cause");
    const error = new DeplixError("wrapped", {
      code: "FILESYSTEM_ERROR",
      cause,
      details: { operation: "read" },
    });

    expect(error.cause).toBe(cause);
    expect(error.details).toEqual({ operation: "read" });
  });

  it("supports specialized subclasses", () => {
    const cases = [
      [new InvalidConfigurationError("a"), "INVALID_CONFIGURATION"],
      [new InvalidProjectPathError("b"), "INVALID_PROJECT_PATH"],
      [new FilesystemError("c"), "FILESYSTEM_ERROR"],
      [new PermissionDeniedError("d"), "PERMISSION_DENIED"],
      [new UnsupportedFeatureError("e"), "UNSUPPORTED_FEATURE"],
      [new FeatureNotImplementedError("f"), "NOT_IMPLEMENTED"],
      [new InvalidInputError("g"), "INVALID_INPUT"],
    ] as const;

    for (const [error, code] of cases) {
      expect(error).toBeInstanceOf(DeplixError);
      expect(error.code).toBe(code);
      expect(error.name).toBe(error.constructor.name);
    }
  });

  it("passes optional cause and details through subclasses", () => {
    const cause = new Error("cause");
    const withOptions = new InvalidInputError("bad", {
      cause,
      details: { field: "name" },
    });
    const withoutOptions = new InvalidInputError("bad");

    expect(withOptions.cause).toBe(cause);
    expect(withOptions.details).toEqual({ field: "name" });
    expect(withoutOptions.cause).toBeUndefined();
    expect(withoutOptions.details).toBeUndefined();
  });
});

describe("isDeplixError", () => {
  it("identifies Deplix errors only", () => {
    expect(isDeplixError(new InvalidInputError("x"))).toBe(true);
    expect(isDeplixError(new Error("x"))).toBe(false);
    expect(isDeplixError("x")).toBe(false);
  });
});

describe("toErrorInfo", () => {
  it("returns safe information for Deplix errors", () => {
    const info = toErrorInfo(new InvalidConfigurationError("bad config"));
    expect(info).toEqual({
      name: "InvalidConfigurationError",
      code: "INVALID_CONFIGURATION",
      message: "bad config",
    });
  });

  it("handles ordinary and non-Error values", () => {
    expect(toErrorInfo(new TypeError("boom"))).toEqual({
      name: "TypeError",
      code: "UNKNOWN",
      message: "boom",
    });
    expect(toErrorInfo("plain failure")).toEqual({
      name: "UnknownError",
      code: "UNKNOWN",
      message: "plain failure",
    });
  });

  it("redacts secrets from messages", () => {
    const info = toErrorInfo(new Error("request failed password=hunter2 token=abc123456789"));

    expect(info.message).not.toContain("hunter2");
    expect(info.message).not.toContain("abc123456789");
    expect(info.message).toContain("[REDACTED]");
  });

  it("does not expose causes, details or stacks", () => {
    const error = new InvalidInputError("bad input", {
      cause: new Error("password=hunter2"),
      details: { apiKey: "secret-value" },
    });

    const info = toErrorInfo(error);
    expect(info).toEqual({
      name: "InvalidInputError",
      code: "INVALID_INPUT",
      message: "bad input",
    });
    expect(info).not.toHaveProperty("cause");
    expect(info).not.toHaveProperty("details");
    expect(info).not.toHaveProperty("stack");
    expect(JSON.stringify(info)).not.toContain("hunter2");
    expect(JSON.stringify(info)).not.toContain("secret-value");
  });

  it("serializes hostile and unusual unknown values safely", () => {
    const throwing = {
      toString(): string {
        throw new Error("cannot stringify");
      },
    };

    for (const value of [null, undefined, 42, false, Symbol("x"), throwing]) {
      const info = toErrorInfo(value);
      expect(typeof info.message).toBe("string");
      expect(() => JSON.stringify(info)).not.toThrow();
    }
  });

  it("handles circular causes without recursing", () => {
    const cause = new Error("root");
    Object.defineProperty(cause, "cause", { value: cause, configurable: true });
    const error = new InvalidInputError("wrapped", { cause });

    expect(toErrorInfo(error)).toEqual({
      name: "InvalidInputError",
      code: "INVALID_INPUT",
      message: "wrapped",
    });
  });
});
