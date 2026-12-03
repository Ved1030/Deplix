import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { 
  createErrorResponse, 
  handleInfoCommand, 
  handleConfigShowCommand, 
  handleConfigValidateCommand,
  FEATURE_AVAILABILITY
} from "../../../../src/cli/router.js";
import type { CliContext } from "../../../../src/cli/context.js";
import type { JsonResponse } from "../../../../src/cli/output/json.js";
import { createTempDir, removeTempDir } from "../../helpers/temp.js";

// Mock @clack/prompts to avoid interactive prompts in tests
vi.mock("@clack/prompts", () => ({
  select: vi.fn().mockResolvedValue("option1"),
  text: vi.fn().mockResolvedValue("test"),
  confirm: vi.fn().mockResolvedValue(true),
  isCancel: vi.fn().mockReturnValue(false),
  intro: vi.fn(),
  outro: vi.fn(),
}));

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
      isStderrTTY: true,
      width: 80,
      height: 24,
      colorSupport: 3,
      unicodeSupport: true,
      isDumb: false,
      isCI: false,
      noColor: false,
      forceColor: false,
      term: "xterm-256color",
      termProgram: undefined,
      isWindows: false,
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

describe("CLI Router Extended", () => {
  describe("FEATURE_AVAILABILITY", () => {
    it("contains all expected features", () => {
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

  describe("createErrorResponse", () => {
    it("handles error with code property", () => {
      const error = new Error("Test error") as Error & { code: string };
      error.code = "TEST_CODE";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("ERROR");
    });

    it("handles null error", () => {
      const response = createErrorResponse("test", null);
      expect(response.error?.code).toBe("UNKNOWN");
      expect(response.error?.message).toBe("null");
    });

    it("handles undefined error", () => {
      const response = createErrorResponse("test", undefined);
      expect(response.error?.code).toBe("UNKNOWN");
      expect(response.error?.message).toBe("undefined");
    });

    it("handles CancellationError by name", () => {
      const error = new Error("Cancelled") as Error & { code: string };
      error.name = "CancellationError";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("CANCELLED");
    });

    it("handles error with ERR_CANCELLED code", () => {
      const error = new Error("Cancelled") as Error & { code: string };
      error.code = "ERR_CANCELLED";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("CANCELLED");
    });
  });

  describe("handleInfoCommand", () => {
    it("returns info with workspace path", async () => {
      const context = createMockContext();
      const result = await handleInfoCommand(context as unknown as CliContext);
      expect(result.success).toBe(true);
      expect(result.data?.workspace).toBe("/test/project");
    });

    it("returns config source detection with config file", async () => {
      const tempDir = await createTempDir("deplix-config-test-");
      const { writeFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      await writeFile(join(tempDir, "deplix.config.json"), "{}");

      const mockSdk = {
        isInitialized: true,
        config: {
          projectPath: tempDir,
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
          projectPath: tempDir,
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

      const context = {
        workspace: tempDir,
        sdk: mockSdk,
        config: mockSdk.config,
        terminal: {
          isTTY: true,
          isStderrTTY: true,
          width: 80,
          height: 24,
          colorSupport: 3,
          unicodeSupport: true,
          isDumb: false,
          isCI: false,
          noColor: false,
          forceColor: false,
          term: "xterm-256color",
          termProgram: undefined,
          isWindows: false,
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
      };

      const result = await handleInfoCommand(context as unknown as CliContext);
      expect(result.success).toBe(true);
      await removeTempDir(tempDir);
    });
  });

  describe("handleConfigShowCommand", () => {
    it("shows config with all sections", async () => {
      const context = createMockContext();
      const result = await handleConfigShowCommand(context as unknown as CliContext);
      expect(result.success).toBe(true);
      expect(result.data?.projectPath).toBeDefined();
      expect(result.data?.permissions).toBeDefined();
    });
  });

  describe("handleConfigValidateCommand", () => {
    it("validates config successfully", async () => {
      const context = createMockContext();
      const result = await handleConfigValidateCommand(context as unknown as CliContext);
      expect(result.success).toBe(true);
      expect(result.data?.valid).toBe(true);
    });
  });
});