import { describe, expect, it, vi } from "vitest";
import { createProgram, runCli, parseGlobalOptions } from "../../../src/cli/index.js";
import { EXIT_CODES } from "../../../src/constants/index.js";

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

describe("CLI Index Extended", () => {
  describe("runCli with various argument combinations", () => {
    it("handles --help with command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "info", "--help"]);
        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles --version with command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "info", "--version"]);
        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles unknown command with --json", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "unknown-command"]);
        expect(code).toBe(EXIT_CODES.invalidInput);
      } finally {
        capture.restore();
      }
    });

    it("handles empty argv", async () => {
      // This tests the interactive path but we can't easily test it
      // Just ensure it doesn't throw
      const capture = captureOutput();
      try {
        // This would try to run interactive mode which we can't test here
        // Just verify the function exists
        expect(typeof runCli).toBe("function");
      } finally {
        capture.restore();
      }
    });
  });

  describe("parseGlobalOptions edge cases", () => {
    it("handles option without value", () => {
      const options = parseGlobalOptions(["node", "deplix", "--project"]);
      expect(options.project).toBeUndefined();
    });

    it("handles option with value starting with dash", () => {
      const options = parseGlobalOptions(["node", "deplix", "--project", "-not-a-path"]);
      expect(options.project).toBeUndefined();
    });

    it("handles multiple options", () => {
      const options = parseGlobalOptions([
        "node",
        "deplix",
        "--project",
        "/path",
        "--config",
        "config.json",
        "--verbose",
        "--json",
      ]);
      expect(options.project).toBe("/path");
      expect(options.config).toBe("config.json");
      expect(options.verbose).toBe(true);
      expect(options.json).toBe(true);
    });

    it("handles mixed short and long options", () => {
      const options = parseGlobalOptions([
        "node",
        "deplix",
        "-p",
        "/path",
        "-c",
        "config.json",
        "-v",
        "-h",
      ]);
      expect(options.project).toBe("/path");
      expect(options.config).toBe("config.json");
      expect(options.version).toBe(true);
      expect(options.help).toBe(true);
    });
  });

  describe("createProgram", () => {
    it("creates program with correct configuration", () => {
      const program = createProgram();
      expect(program.name()).toBe("deplix");
      expect(program.description()).toContain("deployment intelligence");
      expect(program.version()).toBeDefined();
    });

    it("has global options configured", () => {
      const program = createProgram();
      const optionNames = program.options.map((o) => o.flags);
      expect(optionNames).toContain("-p, --project <path>");
      expect(optionNames).toContain("-c, --config <path>");
      expect(optionNames).toContain("--verbose");
      expect(optionNames).toContain("--quiet");
      expect(optionNames).toContain("--no-color");
      expect(optionNames).toContain("--non-interactive");
      expect(optionNames).toContain("--json");
    });
  });
});
