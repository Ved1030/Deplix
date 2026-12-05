import { describe, expect, it, vi } from "vitest";
import { createProgram, runCli, parseGlobalOptions } from "../../src/cli/index.js";
import { EXIT_CODES, PRODUCT_NAME, VERSION } from "../../src/constants/index.js";
import { resetTerminalCapabilities } from "../../src/cli/utils/terminal.js";
import { createTempDir, removeTempDir, writeTextFile } from "../helpers/temp.js";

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

describe("CLI Integration", () => {
  describe("CLI metadata", () => {
    it("uses the product name and description", () => {
      const program = createProgram();
      expect(program.name()).toBe(PRODUCT_NAME);
      expect(program.description()).toContain("deployment intelligence");
    });
  });

  describe("parseGlobalOptions", () => {
    it("parses --project option", () => {
      const options = parseGlobalOptions(["node", "deplix", "--project", "/path/to/project"]);
      expect(options.project).toBe("/path/to/project");
    });

    it("parses -p shorthand", () => {
      const options = parseGlobalOptions(["node", "deplix", "-p", "/path/to/project"]);
      expect(options.project).toBe("/path/to/project");
    });

    it("parses --config option", () => {
      const options = parseGlobalOptions(["node", "deplix", "--config", "/path/to/config.json"]);
      expect(options.config).toBe("/path/to/config.json");
    });

    it("parses -c shorthand", () => {
      const options = parseGlobalOptions(["node", "deplix", "-c", "/path/to/config.json"]);
      expect(options.config).toBe("/path/to/config.json");
    });

    it("parses --verbose", () => {
      const options = parseGlobalOptions(["node", "deplix", "--verbose"]);
      expect(options.verbose).toBe(true);
    });

    it("parses --quiet", () => {
      const options = parseGlobalOptions(["node", "deplix", "--quiet"]);
      expect(options.quiet).toBe(true);
    });

    it("parses --no-color", () => {
      const options = parseGlobalOptions(["node", "deplix", "--no-color"]);
      expect(options.noColor).toBe(true);
    });

    it("parses --non-interactive", () => {
      const options = parseGlobalOptions(["node", "deplix", "--non-interactive"]);
      expect(options.nonInteractive).toBe(true);
    });

    it("parses --json", () => {
      const options = parseGlobalOptions(["node", "deplix", "--json"]);
      expect(options.json).toBe(true);
    });

    it("parses --help", () => {
      const options = parseGlobalOptions(["node", "deplix", "--help"]);
      expect(options.help).toBe(true);
    });

    it("parses -h shorthand", () => {
      const options = parseGlobalOptions(["node", "deplix", "-h"]);
      expect(options.help).toBe(true);
    });

    it("parses --version", () => {
      const options = parseGlobalOptions(["node", "deplix", "--version"]);
      expect(options.version).toBe(true);
    });

    it("parses -v shorthand", () => {
      const options = parseGlobalOptions(["node", "deplix", "-v"]);
      expect(options.version).toBe(true);
    });

    it("ignores unknown options", () => {
      const options = parseGlobalOptions(["node", "deplix", "--unknown"]);
      expect(options).toEqual({});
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

    it("prints help when run with --non-interactive and no args", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--non-interactive"]);
        const output = capture.stdout.join("") + capture.stderr.join("");

        expect(code).toBe(EXIT_CODES.success);
        expect(output).toContain(PRODUCT_NAME);
        expect(output).toContain("Usage: deplix");
        expect(output).toContain("--help");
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

    it("runs info command with --json", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "info"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.command).toBe("info");
        expect(parsed.success).toBe(true);
        expect(parsed.data).toBeDefined();
        expect(parsed.data.version).toBe(VERSION);
      } finally {
        capture.restore();
      }
    });

    it("runs config show command with --json", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "config", "show"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.command).toBe("config show");
        expect(parsed.success).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it("runs config validate command with --json", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "config", "validate"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.command).toBe("config validate");
        expect(parsed.success).toBe(true);
        expect(parsed.data.valid).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it.each(["diagnose", "rules"])("runs %s with a clean JSON envelope", async (command) => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", command, "--category", "runtime", "--json"]);
        expect(code).toBe(EXIT_CODES.success);
        const parsed = JSON.parse(capture.stdout.join(""));
        expect(parsed).toMatchObject({ schemaVersion: 1, command, success: true });
        if (command === "diagnose") {
          expect(parsed.data).toMatchObject({ statistics: { filesModified: 0 } });
        } else {
          expect(parsed.data).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ id: "RUN-001", category: "runtime" }),
            ]),
          );
        }
      } finally {
        capture.restore();
      }
    });

    it("runs scan command successfully with --json", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "scan"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.command).toBe("scan");
        expect(parsed.success).toBe(true);
        expect(parsed.data.schemaVersion).toBe("1.0.0");
        expect(parsed.data.project).toBeDefined();
        expect(parsed.data.project.name).toBe("deplix");
        expect(parsed.data.languages).toBeDefined();
        expect(Array.isArray(parsed.data.languages)).toBe(true);
        expect(parsed.data.frameworks).toBeDefined();
        expect(Array.isArray(parsed.data.frameworks)).toBe(true);
        expect(parsed.data.applications).toBeDefined();
        expect(Array.isArray(parsed.data.applications)).toBe(true);
        expect(parsed.data.dependencies).toBeDefined();
        expect(Array.isArray(parsed.data.dependencies)).toBe(true);
        expect(parsed.data.environment).toBeDefined();
        expect(parsed.data.scan).toBeDefined();
        expect(parsed.data.scan.filesDiscovered).toBeGreaterThan(0);
        expect(parsed.data.scan.durationMs).toBeGreaterThan(0);
        expect(parsed.data.scan.completionStatus).toBe("complete");
      } finally {
        capture.restore();
      }
    });

    it("runs scan command with --workspace option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli([
          "node",
          "deplix",
          "--json",
          "scan",
          "--workspace",
          process.cwd(),
        ]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(true);
        expect(parsed.data.project.projectRoot).toBe(process.cwd());
      } finally {
        capture.restore();
      }
    });

    it.each([[], ["--json"]])("redacts Compose values from scan output (%j)", async (...mode) => {
      const workspace = await createTempDir("deplix-cli-canary-");
      const canary = "synthetic-compose-password-930fc6";
      await writeTextFile(
        `${workspace}/compose.yaml`,
        `services:\n  db:\n    image: mongo:7\n    environment:\n      DB_PASSWORD: ${canary}\n`,
      );
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "scan", "--workspace", workspace, ...mode]);

        expect(code).toBe(EXIT_CODES.success);
        expect(capture.stdout.join("")).toContain("mongodb");
        expect(capture.stdout.join("")).not.toContain(canary);
        expect(capture.stderr.join("")).not.toContain(canary);
      } finally {
        capture.restore();
        await removeTempDir(workspace);
      }
    });

    it("returns error for scan with nonexistent workspace", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli([
          "node",
          "deplix",
          "--json",
          "scan",
          "--workspace",
          "/nonexistent/path/that/does/not/exist",
        ]);

        expect(code).toBe(EXIT_CODES.failure);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(false);
        expect(parsed.error).toBeDefined();
      } finally {
        capture.restore();
      }
    });

    it("returns not implemented for fix --basic command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "fix", "--basic"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(true);
        expect(parsed.data.feature).toContain("fix");
        expect(parsed.meta.notImplemented).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it("returns not implemented for fix --ai command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "fix", "--ai"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(true);
        expect(parsed.data.feature).toContain("fix");
        expect(parsed.meta.notImplemented).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it("returns not implemented for verify command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "verify"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(true);
        expect(parsed.data.feature).toContain("verify");
        expect(parsed.meta.notImplemented).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it("returns not implemented for rollback command", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--json", "rollback"]);

        expect(code).toBe(EXIT_CODES.success);
        const output = capture.stdout.join("");
        const parsed = JSON.parse(output);
        expect(parsed.success).toBe(true);
        expect(parsed.data.feature).toContain("rollback");
        expect(parsed.meta.notImplemented).toBe(true);
      } finally {
        capture.restore();
      }
    });

    it("handles global --project option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--project", process.cwd(), "--json", "info"]);

        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles global --config option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli([
          "node",
          "deplix",
          "--config",
          "deplix.config.json",
          "--json",
          "info",
        ]);

        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles --verbose option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--verbose", "--json", "info"]);

        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles --quiet option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--quiet", "--json", "info"]);

        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });

    it("handles --no-color option", async () => {
      const capture = captureOutput();
      try {
        const code = await runCli(["node", "deplix", "--no-color", "--json", "info"]);

        expect(code).toBe(EXIT_CODES.success);
      } finally {
        capture.restore();
      }
    });
  });

  describe("Zero-argument interactive launch regression", () => {
    it("uses help for zero-argument CI launches without entering the TUI", async () => {
      vi.stubEnv("CI", "true");
      resetTerminalCapabilities();
      const capture = captureOutput();
      try {
        expect(await runCli(["node", "deplix"])).toBe(EXIT_CODES.success);
        expect(capture.stdout.join("")).toContain("Usage:");
        expect(capture.stdout.join("")).not.toContain("CHOOSE A WORKSPACE");
        expect(capture.stdout.join("")).not.toContain("\x1b[?1049h");
      } finally {
        capture.restore();
        vi.unstubAllEnvs();
        resetTerminalCapabilities();
      }
    });
  });
});
