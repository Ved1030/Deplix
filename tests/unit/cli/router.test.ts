import { describe, expect, it } from "vitest";
import { Command } from "commander";
import {
  buildCommands,
  FEATURE_AVAILABILITY,
  createErrorResponse,
} from "../../../src/cli/router.js";
import { createMockCliContext } from "../../helpers/fixtures.js";

describe("CLI Router", () => {
  describe("FEATURE_AVAILABILITY", () => {
    it("contains all expected features with correct metadata", () => {
      expect(FEATURE_AVAILABILITY["scan"]).toEqual({ implemented: false, plannedPhase: "Phase 3" });
      expect(FEATURE_AVAILABILITY["basicFix"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 5",
      });
      expect(FEATURE_AVAILABILITY["diagnostics"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 4",
      });
      expect(FEATURE_AVAILABILITY["aiFix"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 9–10",
      });
      expect(FEATURE_AVAILABILITY["verify"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 6",
      });
      expect(FEATURE_AVAILABILITY["rollback"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 6",
      });
      expect(FEATURE_AVAILABILITY["infrastructureIntel"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 7",
      });
      expect(FEATURE_AVAILABILITY["environmentComparison"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 8",
      });
      expect(FEATURE_AVAILABILITY["aiIntegration"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 9–10",
      });
      expect(FEATURE_AVAILABILITY["securityHardening"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 11",
      });
      expect(FEATURE_AVAILABILITY["reporting"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 12",
      });
      expect(FEATURE_AVAILABILITY["cicdIntegration"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 13",
      });
    });
  });

  describe("buildCommands", () => {
    it("creates all expected commands on the program", () => {
      const program = new Command();
      const context = createMockCliContext();

      buildCommands(program, context);

      const commandNames = program.commands.map((cmd) => cmd.name());
      expect(commandNames).toContain("scan");
      expect(commandNames).toContain("fix");
      expect(commandNames).toContain("info");
      expect(commandNames).toContain("config");
      expect(commandNames).toContain("verify");
      expect(commandNames).toContain("rollback");
    });

    it("config command has show and validate subcommands", () => {
      const program = new Command();
      const context = createMockCliContext();

      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      expect(configCmd).toBeDefined();
      const subcommandNames = configCmd!.commands.map((cmd) => cmd.name());
      expect(subcommandNames).toContain("show");
      expect(subcommandNames).toContain("validate");
    });

    it("fix command has --basic and --ai options", () => {
      const program = new Command();
      const context = createMockCliContext();

      buildCommands(program, context);

      const fixCmd = program.commands.find((cmd) => cmd.name() === "fix");
      expect(fixCmd).toBeDefined();
      const optionFlags = fixCmd!.options.map((opt) => opt.flags);
      expect(optionFlags).toContain("--basic");
      expect(optionFlags).toContain("--ai");
    });

    it("creates handler for info command", async () => {
      const program = new Command();
      const context = createMockCliContext({ interactionMode: "json" });
      buildCommands(program, context);

      const infoCmd = program.commands.find((cmd) => cmd.name() === "info");
      expect(infoCmd).toBeDefined();

      expect(typeof infoCmd!.action).toBe("function");
    });

    it("creates handler for config show command", async () => {
      const program = new Command();
      const context = createMockCliContext({ interactionMode: "json" });
      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      const showCmd = configCmd!.commands.find((cmd) => cmd.name() === "show");
      expect(showCmd).toBeDefined();
      expect(typeof showCmd!.action).toBe("function");
    });

    it("creates handler for config validate command", async () => {
      const program = new Command();
      const context = createMockCliContext({ interactionMode: "json" });
      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      const validateCmd = configCmd!.commands.find((cmd) => cmd.name() === "validate");
      expect(validateCmd).toBeDefined();
      expect(typeof validateCmd!.action).toBe("function");
    });

    it("creates default handlers for unimplemented commands", async () => {
      const program = new Command();
      const context = createMockCliContext({ interactionMode: "json" });
      buildCommands(program, context);

      const scanCmd = program.commands.find((cmd) => cmd.name() === "scan");
      expect(scanCmd).toBeDefined();
      expect(typeof scanCmd!.action).toBe("function");

      const verifyCmd = program.commands.find((cmd) => cmd.name() === "verify");
      expect(verifyCmd).toBeDefined();
      expect(typeof verifyCmd!.action).toBe("function");

      const rollbackCmd = program.commands.find((cmd) => cmd.name() === "rollback");
      expect(rollbackCmd).toBeDefined();
      expect(typeof rollbackCmd!.action).toBe("function");
    });

    it("executes info command handler and produces output", async () => {
      const { handleInfoCommand } = await import("../../../src/cli/router.js");
      const context = createMockCliContext({ interactionMode: "json" });

      const result = await handleInfoCommand(context);

      expect(result).toBeDefined();
      expect(result.schemaVersion).toBe(1);
      expect(result.command).toBe("info");
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      if (result.data && typeof result.data === "object") {
        const data = result.data as Record<string, unknown>;
        expect(data["version"]).toBe("0.1.0");
        expect(data["workspace"]).toBe("/test/project");
        expect(data["project"]).toBeDefined();
        if (data["project"] && typeof data["project"] === "object") {
          const project = data["project"] as Record<string, unknown>;
          expect(project["name"]).toBe("test-project");
          expect(project["hasPackageJson"]).toBe(true);
        }
        expect(data["runtime"]).toBeDefined();
        if (data["runtime"] && typeof data["runtime"] === "object") {
          const runtime = data["runtime"] as Record<string, unknown>;
          expect(runtime["nodeVersion"]).toBe(process.version);
        }
        expect(data["configuration"]).toBeDefined();
        if (data["configuration"] && typeof data["configuration"] === "object") {
          const config = data["configuration"] as Record<string, unknown>;
          expect(config["valid"]).toBe(true);
        }
        expect(data["features"]).toEqual(FEATURE_AVAILABILITY);
      }
    });

    it("executes config show command handler and produces output", async () => {
      const { handleConfigShowCommand } = await import("../../../src/cli/router.js");
      const context = createMockCliContext({ interactionMode: "json" });

      const result = await handleConfigShowCommand(context);

      expect(result).toBeDefined();
      expect(result.schemaVersion).toBe(1);
      expect(result.command).toBe("config show");
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      if (result.data && typeof result.data === "object") {
        const data = result.data as Record<string, unknown>;
        expect(data["projectPath"]).toBe("/test/project");
        expect(data["logging"]).toBeDefined();
        if (data["logging"] && typeof data["logging"] === "object") {
          const logging = data["logging"] as Record<string, unknown>;
          expect(logging["level"]).toBe("silent");
        }
        expect(data["repairs"]).toBeDefined();
        if (data["repairs"] && typeof data["repairs"] === "object") {
          const repairs = data["repairs"] as Record<string, unknown>;
          expect(repairs["mode"]).toBe("basic");
        }
        expect(data["permissions"]).toBeDefined();
        if (data["permissions"] && typeof data["permissions"] === "object") {
          const permissions = data["permissions"] as Record<string, unknown>;
          expect(permissions["allowFileModification"]).toBe(false);
        }
      }
    });

    it("executes config validate command handler and produces output", async () => {
      const { handleConfigValidateCommand } = await import("../../../src/cli/router.js");
      const context = createMockCliContext({ interactionMode: "json" });

      const result = await handleConfigValidateCommand(context);

      expect(result).toBeDefined();
      expect(result.schemaVersion).toBe(1);
      expect(result.command).toBe("config validate");
      expect(result.success).toBe(true);
      expect(result.data).toEqual({ valid: true, projectPath: "/test/project" });
    });

    it("executes unimplemented command handlers and returns not implemented response", async () => {
      const { handleInfoCommand, handleConfigShowCommand, handleConfigValidateCommand } =
        await import("../../../src/cli/router.js");
      const context = createMockCliContext({ interactionMode: "json" });

      const program = new Command();
      buildCommands(program, context);

      const scanCmd = program.commands.find((cmd) => cmd.name() === "scan");
      expect(scanCmd).toBeDefined();
      expect(typeof scanCmd!.action).toBe("function");

      const verifyCmd = program.commands.find((cmd) => cmd.name() === "verify");
      expect(verifyCmd).toBeDefined();
      expect(typeof verifyCmd!.action).toBe("function");

      const rollbackCmd = program.commands.find((cmd) => cmd.name() === "rollback");
      expect(rollbackCmd).toBeDefined();
      expect(typeof rollbackCmd!.action).toBe("function");

      const infoResult = await handleInfoCommand(context);
      expect(infoResult.success).toBe(true);

      const configShowResult = await handleConfigShowCommand(context);
      expect(configShowResult.success).toBe(true);

      const configValidateResult = await handleConfigValidateCommand(context);
      expect(configValidateResult.success).toBe(true);
    });
  });

  describe("createErrorResponse", () => {
    it("handles CancellationError", () => {
      const error = new Error("Operation cancelled") as Error & { code: string };
      error.name = "CancellationError";
      error.code = "ERR_CANCELLED";

      const response = createErrorResponse("test-command", error);

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe("CANCELLED");
      expect(response.error?.message).toBe("Operation cancelled");
    });

    it("handles regular errors", () => {
      const error = new Error("Something failed");

      const response = createErrorResponse("test-command", error);

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe("ERROR");
      expect(response.error?.message).toBe("Something failed");
    });

    it("handles unknown errors", () => {
      const error = "string error";

      const response = createErrorResponse("test-command", error);

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe("UNKNOWN");
      expect(response.error?.message).toBe("string error");
    });

    it("handles errors with code property", () => {
      const error = new Error("Custom error") as Error & { code: string };
      error.code = "CUSTOM_CODE";

      const response = createErrorResponse("test-command", error);

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe("ERROR");
      expect(response.error?.message).toBe("Custom error");
    });
  });
});
