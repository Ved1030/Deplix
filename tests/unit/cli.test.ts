import { describe, expect, it, vi } from "vitest";
import { createProgram, runCli } from "../../src/cli/index.js";
import { EXIT_CODES, PRODUCT_NAME, VERSION } from "../../src/constants/index.js";

interface CapturedOutput {
  stdout: string[];
  stderr: string[];
  restore: () => void;
}

function captureOutput(): CapturedOutput {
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

  return {
    stdout,
    stderr,
    restore() {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    },
  };
}

describe("CLI metadata", () => {
  it("uses the product name and description", () => {
    const program = createProgram();
    expect(program.name()).toBe(PRODUCT_NAME);
    expect(program.description()).toContain("deployment intelligence");
  });
});

describe("CLI behavior", () => {
  it("prints help and exits successfully", async () => {
    const capture = captureOutput();
    try {
      const code = await runCli(["node", "deplix", "--help"]);
      const output = capture.stdout.join("");

      expect(code).toBe(EXIT_CODES.success);
      expect(output).toContain("Usage: deplix");
      expect(output).toContain("--version");
      expect(output).toContain("--help");
    } finally {
      capture.restore();
    }
  });

  it("prints the version and exits successfully", async () => {
    const capture = captureOutput();
    try {
      const code = await runCli(["node", "deplix", "--version"]);

      expect(code).toBe(EXIT_CODES.success);
      expect(capture.stdout.join("")).toContain(VERSION);
    } finally {
      capture.restore();
    }
  });

  it("prints an introductory message when run without arguments", async () => {
    const capture = captureOutput();
    try {
      const code = await runCli(["node", "deplix"]);
      const output = capture.stdout.join("");

      expect(code).toBe(EXIT_CODES.success);
      expect(output).toContain(PRODUCT_NAME);
      expect(output).toContain("Detect. Diagnose. Fix. Deploy.");
      expect(output).toContain("Phase 1");
      expect(output).toContain("not implemented");
      expect(output).toContain("deplix --help");
    } finally {
      capture.restore();
    }
  });

  it("returns an invalid-input exit code for unknown options", async () => {
    const capture = captureOutput();
    try {
      const code = await runCli(["node", "deplix", "--does-not-exist"]);

      expect(code).toBe(EXIT_CODES.invalidInput);
      expect(capture.stderr.join("").toLowerCase()).toContain("unknown option");
    } finally {
      capture.restore();
    }
  });

  it("returns an invalid-input exit code for unexpected arguments", async () => {
    const capture = captureOutput();
    try {
      const code = await runCli(["node", "deplix", "unexpected-command"]);

      expect(code).toBe(EXIT_CODES.invalidInput);
    } finally {
      capture.restore();
    }
  });
});
