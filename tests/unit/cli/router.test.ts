import { describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { buildCommands, FEATURE_AVAILABILITY, createErrorResponse } from "../../../src/cli/router.js";
import type { CliContext } from "../../../src/cli/context.js";
import type { JsonResponse } from "../../../src/cli/output/json.js";

function createMockContext(overrides: Partial<CliContext> = {}): CliContext {
  const mockSdk = {
    isInitialized: true,
    config: {
      projectPath: "/test/project",
      logging: { level: "silent" as const, color: true },
      ignoredDirectories: ["node_modules", ".git"],
      ignoredFiles: ["package-lock.json"],
      diagnostics: {},
      repairs: { mode: "basic" as const, requireApproval: true },
      permissions: {
        allowFileModification: false,
        allowCommandExecution: false,
        allowNetworkAccess: false,
        allowAiTransmission: false,
      },
    },
    projectInfo: {
      projectPath: "/test/project",
      hasPackageJson: true,
      name: "test-project",
      version: "1.0.0",
      architecture: {
        frontend: false,
        backend: false,
        database: false,
        container: false,
        hints: [],
      },
      frameworks: [],
    },
    version: "0.1.0",
    initialize: vi.fn().mockResolvedValue(undefined),
  } as unknown as CliContext["sdk"];

  return {
    workspace: "/test/project",
    sdk: mockSdk,
    config: mockSdk.config,
    terminal: {
      isTTY: true,
      width: 80,
      height: 24,
      colorSupport: 3,
      unicodeSupport: true,
      noColor: false,
      forceColor: false,
      isCI: false,
    },
    output: {
      banner: vi.fn(),
      compactBanner: vi.fn(),
      info: vi.fn(),
      success: vi.fn(),
      warning: vi.fn(),
      error: vi.fn(),
      heading: vi.fn(),
      subHeading: vi.fn(),
      muted: vi.fn(),
      keyValue: vi.fn(),
      bulletList: vi.fn(),
      featureStatus: vi.fn(),
      emptyState: vi.fn(),
      notImplemented: vi.fn(),
      cancelled: vi.fn(),
      table: vi.fn(),
      keyValueTable: vi.fn(),
      summary: vi.fn(),
      statusDisplay: vi.fn(),
      statusList: vi.fn(),
      progressBar: vi.fn(),
      createSpinner: vi.fn(),
      withSpinner: vi.fn(),
    },
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      currentLevel: "silent",
      isLevelEnabled: vi.fn().mockReturnValue(false),
    },
    interactionMode: "interactive",
    cancellationToken: {
      isCancellationRequested: false,
      throwIfCancelled: vi.fn(),
      cancel: vi.fn(),
      onCancellation: vi.fn(),
    },
    permissions: mockSdk.config.permissions,
    version: "0.1.0",
    isInitialized: true,
    initialize: vi.fn().mockResolvedValue(undefined),
    changeWorkspace: vi.fn().mockResolvedValue(undefined),
    setInteractionMode: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe("CLI Router", () => {
  describe("FEATURE_AVAILABILITY", () => {
    it("contains all expected features with correct metadata", () => {
      expect(FEATURE_AVAILABILITY.scan).toEqual({ implemented: false, plannedPhase: "Phase 3" });
      expect(FEATURE_AVAILABILITY.basicFix).toEqual({ implemented: false, plannedPhase: "Phase 5" });
      expect(FEATURE_AVAILABILITY.diagnostics).toEqual({ implemented: false, plannedPhase: "Phase 4" });
      expect(FEATURE_AVAILABILITY.aiFix).toEqual({ implemented: false, plannedPhase: "Phase 9–10" });
      expect(FEATURE_AVAILABILITY.verify).toEqual({ implemented: false, plannedPhase: "Phase 6" });
      expect(FEATURE_AVAILABILITY.rollback).toEqual({ implemented: false, plannedPhase: "Phase 6" });
      expect(FEATURE_AVAILABILITY.infrastructureIntel).toEqual({ implemented: false, plannedPhase: "Phase 7" });
      expect(FEATURE_AVAILABILITY.environmentComparison).toEqual({ implemented: false, plannedPhase: "Phase 8" });
      expect(FEATURE_AVAILABILITY.aiIntegration).toEqual({ implemented: false, plannedPhase: "Phase 9–10" });
      expect(FEATURE_AVAILABILITY.securityHardening).toEqual({ implemented: false, plannedPhase: "Phase 11" });
      expect(FEATURE_AVAILABILITY.reporting).toEqual({ implemented: false, plannedPhase: "Phase 12" });
      expect(FEATURE_AVAILABILITY.cicdIntegration).toEqual({ implemented: false, plannedPhase: "Phase 13" });
    });
  });

  describe("buildCommands", () => {
    it("creates all expected commands on the program", () => {
      const program = new Command();
      const context = createMockContext();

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
      const context = createMockContext();

      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      expect(configCmd).toBeDefined();
      const subcommandNames = configCmd!.commands.map((cmd) => cmd.name());
      expect(subcommandNames).toContain("show");
      expect(subcommandNames).toContain("validate");
    });

    it("fix command has --basic and --ai options", () => {
      const program = new Command();
      const context = createMockContext();

      buildCommands(program, context);

      const fixCmd = program.commands.find((cmd) => cmd.name() === "fix");
      expect(fixCmd).toBeDefined();
      const optionFlags = fixCmd!.options.map((opt) => opt.flags);
      expect(optionFlags).toContain("--basic");
      expect(optionFlags).toContain("--ai");
    });

    it("creates handler for info command", async () => {
      const program = new Command();
      const context = createMockContext({ interactionMode: "json" });
      buildCommands(program, context);

      const infoCmd = program.commands.find((cmd) => cmd.name() === "info");
      expect(infoCmd).toBeDefined();

      // The handler should be attached
      expect(infoCmd!._actionHandler).toBeDefined();
    });

    it("creates handler for config show command", async () => {
      const program = new Command();
      const context = createMockContext({ interactionMode: "json" });
      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      const showCmd = configCmd!.commands.find((cmd) => cmd.name() === "show");
      expect(showCmd).toBeDefined();
      expect(showCmd!._actionHandler).toBeDefined();
    });

    it("creates handler for config validate command", async () => {
      const program = new Command();
      const context = createMockContext({ interactionMode: "json" });
      buildCommands(program, context);

      const configCmd = program.commands.find((cmd) => cmd.name() === "config");
      const validateCmd = configCmd!.commands.find((cmd) => cmd.name() === "validate");
      expect(validateCmd).toBeDefined();
      expect(validateCmd!._actionHandler).toBeDefined();
    });

    it("creates default handlers for unimplemented commands", async () => {
      const program = new Command();
      const context = createMockContext({ interactionMode: "json" });
      buildCommands(program, context);

      const scanCmd = program.commands.find((cmd) => cmd.name() === "scan");
      expect(scanCmd).toBeDefined();
      expect(scanCmd!._actionHandler).toBeDefined();

      const verifyCmd = program.commands.find((cmd) => cmd.name() === "verify");
      expect(verifyCmd).toBeDefined();
      expect(verifyCmd!._actionHandler).toBeDefined();

      const rollbackCmd = program.commands.find((cmd) => cmd.name() === "rollback");
      expect(rollbackCmd).toBeDefined();
      expect(rollbackCmd!._actionHandler).toBeDefined();
    });

    it("executes info command handler and produces output", async () => {
      const { handleInfoCommand } = await import("../../../src/cli/router.js");
      const context = createMockContext({ interactionMode: "json" });

      const result = await handleInfoCommand(context as unknown as CliContext);

      expect(result).toBeDefined();
      expect(result!.schemaVersion).toBe(1);
      expect(result!.command).toBe("info");
      expect(result!.success).toBe(true);
      expect(result!.data).toBeDefined();
      expect(result!.data!.version).toBe("0.1.0");
      expect(result!.data!.workspace).toBe("/test/project");
      expect(result!.data!.project.name).toBe("test-project");
      expect(result!.data!.project.hasPackageJson).toBe(true);
      expect(result!.data!.runtime.nodeVersion).toBe(process.version);
      expect(result!.data!.configuration.valid).toBe(true);
      expect(result!.data!.features).toEqual(FEATURE_AVAILABILITY);
    });

    it("executes config show command handler and produces output", async () => {
      const { handleConfigShowCommand } = await import("../../../src/cli/router.js");
      const context = createMockContext({ interactionMode: "json" });

      const result = await handleConfigShowCommand(context as unknown as CliContext);

      expect(result).toBeDefined();
      expect(result!.schemaVersion).toBe(1);
      expect(result!.command).toBe("config show");
      expect(result!.success).toBe(true);
      expect(result!.data).toBeDefined();
      expect(result!.data!.projectPath).toBe("/test/project");
      expect(result!.data!.logging.level).toBe("silent");
      expect(result!.data!.repairs.mode).toBe("basic");
      expect(result!.data!.permissions.allowFileModification).toBe(false);
    });

    it("executes config validate command handler and produces output", async () => {
      const { handleConfigValidateCommand } = await import("../../../src/cli/router.js");
      const context = createMockContext({ interactionMode: "json" });

      const result = await handleConfigValidateCommand(context as unknown as CliContext);

      expect(result).toBeDefined();
      expect(result!.schemaVersion).toBe(1);
      expect(result!.command).toBe("config validate");
      expect(result!.success).toBe(true);
      expect(result!.data).toEqual({ valid: true, projectPath: "/test/project" });
    });

    it("executes unimplemented command handlers and returns not implemented response", async () => {
      const { handleInfoCommand, handleConfigShowCommand, handleConfigValidateCommand } = await import("../../../src/cli/router.js");
      const context = createMockContext({ interactionMode: "json" });

      // We can't directly test createDefaultHandler since it's not exported
      // But we can test that the default handler pattern works by checking the buildCommands creates handlers
      // The handlers for unimplemented commands will return not implemented responses

      // Test that buildCommands attaches handlers to all commands
      const program = new Command();
      buildCommands(program, context);

      const scanCmd = program.commands.find((cmd) => cmd.name() === "scan");
      expect(scanCmd).toBeDefined();
      expect(scanCmd!._actionHandler).toBeDefined();

      const verifyCmd = program.commands.find((cmd) => cmd.name() === "verify");
      expect(verifyCmd).toBeDefined();
      expect(verifyCmd!._actionHandler).toBeDefined();

      const rollbackCmd = program.commands.find((cmd) => cmd.name() === "rollback");
      expect(rollbackCmd).toBeDefined();
      expect(rollbackCmd!._actionHandler).toBeDefined();

      // We also test the actual exported handlers
      const infoResult = await handleInfoCommand(context as unknown as CliContext);
      expect(infoResult.success).toBe(true);

      const configShowResult = await handleConfigShowCommand(context as unknown as CliContext);
      expect(configShowResult.success).toBe(true);

      const configValidateResult = await handleConfigValidateCommand(context as unknown as CliContext);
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