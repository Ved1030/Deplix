import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { showMainMenu, runMainMenuLoop, MAIN_MENU_ITEMS, MainMenuAction } from "../../../../src/cli/prompts/main-menu.js";
import type { CliContext } from "../../../../src/cli/context.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";

// Mock the base prompts
vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptSelect: vi.fn(),
  promptText: vi.fn(),
  isCancelled: vi.fn(),
  CANCELLED: Symbol("cancelled"),
}));

const { promptSelect, promptText, isCancelled, CANCELLED } = await import("../../../../src/cli/prompts/base.js");

function createMockContext(overrides: Partial<CliContext> = {}): CliContext {
  return {
    workspace: "/test/project",
    sdk: {
      isInitialized: true,
      config: {
        projectPath: "/test/project",
        logging: { level: "silent", color: true },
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
      },
      projectInfo: {
        projectPath: "/test/project",
        hasPackageJson: true,
        name: "test-project",
        version: "1.0.0",
        architecture: { frontend: false, backend: false, database: false, container: false, hints: [] },
        frameworks: [],
      },
      version: "0.1.0",
      initialize: vi.fn().mockResolvedValue(undefined),
    } as any,
    config: {
      projectPath: "/test/project",
      logging: { level: "silent", color: true },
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
    },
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
      term: "xterm",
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
    permissions: {
      allowFileModification: false,
      allowCommandExecution: false,
      allowNetworkAccess: false,
      allowAiTransmission: false,
    },
    version: "0.1.0",
    isInitialized: true,
    initialize: vi.fn().mockResolvedValue(undefined),
    changeWorkspace: vi.fn().mockResolvedValue(undefined),
    setInteractionMode: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe("Main Menu Prompts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("MAIN_MENU_ITEMS", () => {
    it("contains all expected menu items", () => {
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

    it("has correct labels and hints", () => {
      expect(MAIN_MENU_ITEMS[0]).toEqual({
        label: "Detection & Basic Fix",
        value: MainMenuAction.BasicFix,
        hint: "FREE - Rule-based detection and deterministic repairs",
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
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue(MainMenuAction.BasicFix);
      isCancelled.mockReturnValue(false);

      const result = await showMainMenu(mockContext, mockCancellationToken);

      expect(result).toBe(MainMenuAction.BasicFix);
      expect(mockContext.output.banner).toHaveBeenCalledWith("0.1.0", "/test/project");
      expect(mockContext.output.info).toHaveBeenCalledWith("What would you like to do?");
      expect(promptSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "",
          items: MAIN_MENU_ITEMS,
          initialValue: MainMenuAction.BasicFix,
        }),
        mockContext.output,
        mockCancellationToken,
      );
    });

    it("returns CANCELLED when user cancels", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue(CANCELLED);
      isCancelled.mockReturnValue(true);

      const result = await showMainMenu(mockContext, mockCancellationToken);

      expect(result).toBe(CANCELLED);
    });
  });

  describe("runMainMenuLoop", () => {
    it("exits loop when user selects Exit", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValueOnce(MainMenuAction.Exit);
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(promptSelect).toHaveBeenCalledTimes(1);
      expect(mockContext.output.info).toHaveBeenCalledWith("Goodbye!");
    });

    it("handles cancellation", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue(CANCELLED);
      isCancelled.mockReturnValue(true);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.cancelled).toHaveBeenCalled();
    });

    it("continues loop after handling action", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ProjectInfo);
        if (callCount === 2) return Promise.resolve("continue"); // promptContinue
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      // Called for: main menu (ProjectInfo), promptContinue, main menu (Exit)
      expect(promptSelect).toHaveBeenCalledTimes(3);
    });
  });

  describe("handleMainMenuAction - BasicFix", () => {
    it("shows not implemented and prompts to continue", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Detection & Basic Fix");
      expect(mockContext.output.notImplemented).toHaveBeenCalledWith(
        "Detection & Basic Fix",
        "Phase 3 (scanner) / Phase 5 (repairs)",
      );
    });
  });

  describe("handleMainMenuAction - AiFix", () => {
    it("shows AI provider info and warnings", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.AiFix);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Advanced AI Fix");
      expect(mockContext.output.notImplemented).toHaveBeenCalledWith("Advanced AI Fix", "Phase 9–10");
      // Check that warning was called with some message (the first call is "Important notes:")
      expect(mockContext.output.warning).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - ProjectInfo", () => {
    it("shows project information", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.ProjectInfo);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Project Information");
      expect(mockContext.output.summary).toHaveBeenCalled();
    });
  });

  describe("handleMainMenuAction - Configuration", () => {
    it("shows configuration submenu", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Configuration);
        if (callCount === 2) return Promise.resolve("back");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Configuration");
    });
  });

  describe("handleMainMenuAction - Help", () => {
    it("shows help information", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.Help);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      isCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Help & Documentation");
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });
  });
});