import { CancellationToken } from "../../../../src/cli/utils/cancellation.js";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createMockCliContext } from "../../../helpers/fixtures.js";
import * as scannerModule from "../../../../src/scanner/index.js";

vi.mock("@clack/prompts", () => ({
  select: vi.fn().mockResolvedValue("option1"),
  text: vi.fn().mockResolvedValue("test"),
  confirm: vi.fn().mockResolvedValue(true),
  isCancel: vi.fn().mockReturnValue(false),
  intro: vi.fn(),
  outro: vi.fn(),
}));

vi.mock("../../../../src/scanner/index.js", () => ({
  scanProject: vi.fn(),
}));

const mockPromptSelect = vi.fn();
const mockPromptText = vi.fn().mockResolvedValue("test");
const mockIsCancelled = vi.fn().mockReturnValue(false);

vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptSelect: mockPromptSelect,
  promptText: mockPromptText,
  isCancelled: mockIsCancelled,
  CANCELLED: Symbol("cancelled"),
}));

const { CANCELLED } = await import("../../../../src/cli/prompts/base.js");

function createMockSpinner() {
  return {
    setText: vi.fn(),
    succeed: vi.fn(),
    fail: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    get ora() {
      return null;
    },
  };
}

function setupDefaultMocks() {
  mockPromptSelect.mockReset();
  mockPromptText.mockReset();
  mockIsCancelled.mockReset();
  vi.mocked(scannerModule.scanProject).mockReset();
  mockPromptSelect.mockResolvedValue("back");
  mockPromptText.mockResolvedValue("test");
  mockIsCancelled.mockReturnValue(false);
}

describe("Main Menu Prompts", () => {
  beforeEach(() => {
    setupDefaultMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("MAIN_MENU_ITEMS", () => {
    it("contains all expected menu items", async () => {
      const { MAIN_MENU_ITEMS, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      expect(MAIN_MENU_ITEMS).toHaveLength(7);
      expect(MAIN_MENU_ITEMS.map((i) => i.value)).toEqual([
        MainMenuAction.BasicFix,
        MainMenuAction.AiFix,
        MainMenuAction.ProjectInfo,
        MainMenuAction.Configuration,
        MainMenuAction.ChangeWorkspace,
        MainMenuAction.Help,
        MainMenuAction.Exit,
      ]);
    });

    it("has correct labels and hints", async () => {
      const { MAIN_MENU_ITEMS, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      expect(MAIN_MENU_ITEMS[0]).toEqual({
        label: "Detection & Basic Fix",
        value: MainMenuAction.BasicFix,
        hint: "FREE - Rule-based detection (repairs planned for Phase 5)",
      });
      expect(MAIN_MENU_ITEMS[1]).toEqual({
        label: "Advanced AI Fix",
        value: MainMenuAction.AiFix,
        hint: "BYOK - Context-aware AI-assisted diagnosis and repairs",
      });
    });
  });

  describe("showMainMenu", () => {
    it("shows banner and prompts for selection", async () => {
      const { showMainMenu, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue(MainMenuAction.BasicFix);
      mockIsCancelled.mockReturnValue(false);

      const result = await showMainMenu(mockContext, mockContext.cancellationToken);

      expect(result).toBe(MainMenuAction.BasicFix);
      expect(mockContext.output.banner).toHaveBeenCalledWith("0.1.0", "/test/project");
      expect(mockContext.output.info).toHaveBeenCalledWith("What would you like to do?");
      expect(mockPromptSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "",
          items: expect.any(Array),
          initialValue: MainMenuAction.BasicFix,
        }),
        mockContext.output,
        mockContext.cancellationToken,
      );
    });

    it("returns CANCELLED when user cancels", async () => {
      const { showMainMenu } = await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      const result = await showMainMenu(mockContext, mockContext.cancellationToken);

      expect(result).toBe(CANCELLED);
    });
  });

  describe("runMainMenuLoop", () => {
    it("exits loop when user selects Exit", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValueOnce(MainMenuAction.Exit);
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockPromptSelect).toHaveBeenCalledTimes(1);
      expect(mockContext.output.info).toHaveBeenCalledWith("Goodbye!");
    });

    it("handles cancellation", async () => {
      const { runMainMenuLoop } = await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.cancelled).toHaveBeenCalled();
    });

    it("continues loop after handling action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ProjectInfo);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockPromptSelect).toHaveBeenCalledTimes(3);
    });
  });

  describe("handleMainMenuAction - BasicFix", () => {
    it("runs scanner submenu and returns to main menu", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("back");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("DETECTION & BASIC FIX");
      expect(mockPromptSelect).toHaveBeenCalledTimes(3);
    });

    it("handles scan-current flow", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      vi.mocked(scannerModule.scanProject).mockResolvedValue({
        schemaVersion: "1.0.0",
        project: { name: "test", projectRoot: "/test", hasPackageJson: true },
        scan: {
          schemaVersion: "1.0.0",
          scannedAt: new Date().toISOString(),
          projectRoot: "/test",
          durationMs: 100,
          filesDiscovered: 10,
          filesParsed: 5,
          filesScannedForEnv: 3,
          uniqueFilesInspected: 8,
          filesSkipped: 2,
          directoriesInspected: 4,
          detectorsExecuted: 8,
          detectorsSkipped: 0,
          detectorsTotal: 8,
          detectorFailures: 0,
          bytesRead: 1024,
          completionStatus: "complete" as const,
          partialResults: false,
        },
        languages: [],
        frameworks: [],
        runtimes: [],
        packageManagers: [],
        applications: [],
        services: [],
        dependencies: [],
        databases: [],
        environment: {
          referencedVariables: [],
          declaredVariables: [],
          environmentFiles: [],
          publicPrefixedCount: 0,
          declarationDiscoveryStatus: "not-inspected" as const,
          evidence: [],
        },
        infrastructure: [],
        containers: [],
        deployments: [],
        cicd: [],
        relationships: [],
        evidence: [],
        warnings: [],
      });

      mockContext.output.createSpinner = vi.fn().mockReturnValue(createMockSpinner());

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("scan-current");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve("back");
        if (callCount === 5) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValue("test");
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Scanning Project");
    });

    it("handles scan-other flow with valid path", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      vi.mocked(scannerModule.scanProject).mockResolvedValue({
        schemaVersion: "1.0.0",
        project: { name: "test", projectRoot: "/test", hasPackageJson: true },
        scan: {
          schemaVersion: "1.0.0",
          scannedAt: new Date().toISOString(),
          projectRoot: "/test",
          durationMs: 100,
          filesDiscovered: 10,
          filesParsed: 5,
          filesScannedForEnv: 3,
          uniqueFilesInspected: 8,
          filesSkipped: 2,
          directoriesInspected: 4,
          detectorsExecuted: 8,
          detectorsSkipped: 0,
          detectorsTotal: 8,
          detectorFailures: 0,
          bytesRead: 1024,
          completionStatus: "complete" as const,
          partialResults: false,
        },
        languages: [],
        frameworks: [],
        runtimes: [],
        packageManagers: [],
        applications: [],
        services: [],
        dependencies: [],
        databases: [],
        environment: {
          referencedVariables: [],
          declaredVariables: [],
          environmentFiles: [],
          publicPrefixedCount: 0,
          declarationDiscoveryStatus: "not-inspected" as const,
          evidence: [],
        },
        infrastructure: [],
        containers: [],
        deployments: [],
        cicd: [],
        relationships: [],
        evidence: [],
        warnings: [],
      });

      mockContext.output.createSpinner = vi.fn().mockReturnValue(createMockSpinner());

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("scan-other");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve("back");
        if (callCount === 5) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValueOnce("/new/path");
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockPromptText).toHaveBeenCalled();
    });

    it("handles scan-other flow with cancelled path input", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("scan-other");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve("back");
        if (callCount === 5) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValueOnce(CANCELLED);
      mockIsCancelled.mockReturnValueOnce(true).mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      // The flow should continue after cancelled path input
      expect(mockPromptSelect).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - AiFix", () => {
    it("shows AI provider info and warnings", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.AiFix);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Advanced AI Fix");
      expect(mockContext.output.notImplemented).toHaveBeenCalledWith(
        "Advanced AI Fix",
        "Phase 9–10",
      );
      expect(mockContext.output.warning).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - ProjectInfo", () => {
    it("shows project information", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ProjectInfo);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Project Information");
      expect(mockContext.output.summary).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - Configuration", () => {
    it("shows configuration submenu", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("back");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Configuration");
    });

    it("handles view config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("view");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.summary).toHaveBeenCalled();
    });

    it("handles source config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("source");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.info).toHaveBeenCalled();
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });

    it("handles validate config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("validate");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.success).toHaveBeenCalledWith("Configuration is valid.");
    });

    it("handles logging config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("logging");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.summary).toHaveBeenCalled();
    });

    it("handles ignored-dirs config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("ignored-dirs");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.info).toHaveBeenCalled();
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });

    it("handles ignored-files config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("ignored-files");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.info).toHaveBeenCalled();
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });

    it("handles permissions config action", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("permissions");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.summary).toHaveBeenCalled();
    });

    it("handles ai config action when configured", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext({
        config: {
          projectPath: "/test",
          logging: { level: "info", color: true },
          ignoredDirectories: [],
          ignoredFiles: [],
          diagnostics: {},
          repairs: { mode: "basic", requireApproval: true },
          permissions: {
            allowFileModification: false,
            allowCommandExecution: false,
            allowNetworkAccess: false,
            allowAiTransmission: false,
          },
          ai: {
            provider: "openai",
            model: "gpt-4",
            apiKeyEnvVar: "OPENAI_API_KEY",
            baseUrl: "https://api.openai.com",
          },
        },
      });

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("ai");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.summary).toHaveBeenCalled();
    });

    it("handles ai config action when not configured", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("ai");
        if (callCount === 3) return Promise.resolve("back");
        if (callCount === 4) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.info).toHaveBeenCalledWith("No AI provider configured.");
    });
  });

  describe("handleMainMenuAction - Help", () => {
    it("shows help information", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Help);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Help & Documentation");
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - ChangeWorkspace", () => {
    it("changes workspace successfully", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        // First showMainMenu call returns ChangeWorkspace
        if (callCount === 1) return Promise.resolve(MainMenuAction.ChangeWorkspace);
        // showMainMenu called again after changeWorkspace returns
        if (callCount === 2) return Promise.resolve(MainMenuAction.Exit);
        // The flow calls showMainMenu again after changeWorkspace
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValueOnce("/new/workspace");
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Change Workspace");
      expect(mockContext.changeWorkspace).toHaveBeenCalledWith("/new/workspace");
      expect(mockContext.output.success).toHaveBeenCalled();
    });

    it("handles cancelled workspace input", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ChangeWorkspace);
        if (callCount === 2) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValueOnce(CANCELLED);
      mockIsCancelled.mockReturnValueOnce(true).mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.changeWorkspace).not.toHaveBeenCalled();
    });

    it("handles workspace change error", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ChangeWorkspace);
        if (callCount === 2) return Promise.resolve(MainMenuAction.Exit);
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        throw new Error(`Unexpected promptSelect call #${callCount}`);
      });
      mockPromptText.mockResolvedValueOnce("/invalid/path");
      mockIsCancelled.mockReturnValue(false);
      vi.mocked(mockContext.changeWorkspace).mockRejectedValueOnce(new Error("Permission denied"));

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.error).toHaveBeenCalled();
    });
  });

  describe("showHelp", () => {
    it("displays help information", async () => {
      const { showHelp } = await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValueOnce("continue");
      mockIsCancelled.mockReturnValue(false);

      await showHelp(mockContext.output);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Help & Documentation");
      expect(mockContext.output.info).toHaveBeenCalled();
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });
  });

  describe("promptContinue", () => {
    it("prompts user to continue", async () => {
      const { promptContinue } = await import("../../../../src/cli/prompts/main-menu.js");
      const mockOutput = createMockCliContext().output;

      mockPromptSelect.mockResolvedValueOnce("continue");
      mockIsCancelled.mockReturnValue(false);

      await promptContinue(mockOutput);

      expect(mockPromptSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Press Enter to continue...",
          items: [{ label: "Continue", value: "continue" }],
          initialValue: "continue",
        }),
        mockOutput,
        undefined,
      );
    });

    it("passes cancellation token when provided", async () => {
      const { promptContinue } = await import("../../../../src/cli/prompts/main-menu.js");
      const mockOutput = createMockCliContext().output;
      const mockToken = new CancellationToken();

      mockPromptSelect.mockResolvedValueOnce("continue");
      mockIsCancelled.mockReturnValue(false);

      await promptContinue(mockOutput, mockToken);

      expect(mockPromptSelect).toHaveBeenCalledWith(expect.any(Object), mockOutput, mockToken);
    });
  });
});
