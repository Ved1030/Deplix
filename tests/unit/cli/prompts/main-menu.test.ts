import { describe, expect, it, vi, beforeEach } from "vitest";
import { createMockCliContext } from "../../../helpers/fixtures.js";

vi.mock("@clack/prompts", () => ({
  select: vi.fn().mockResolvedValue("option1"),
  text: vi.fn().mockResolvedValue("test"),
  confirm: vi.fn().mockResolvedValue(true),
  isCancel: vi.fn().mockReturnValue(false),
  intro: vi.fn(),
  outro: vi.fn(),
}));

const mockPromptSelect = vi.fn().mockResolvedValue("back");
const mockPromptText = vi.fn().mockResolvedValue("test");
const mockIsCancelled = vi.fn().mockReturnValue(false);

vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptSelect: mockPromptSelect,
  promptText: mockPromptText,
  isCancelled: mockIsCancelled,
  CANCELLED: Symbol("cancelled"),
}));

const { CANCELLED } = await import("../../../../src/cli/prompts/base.js");

describe("Main Menu Prompts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPromptSelect.mockResolvedValue("back");
    mockPromptText.mockResolvedValue("test");
    mockIsCancelled.mockReturnValue(false);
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
        return Promise.resolve(MainMenuAction.Exit);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockPromptSelect).toHaveBeenCalledTimes(3);
    });
  });

  describe("handleMainMenuAction - BasicFix", () => {
    it("shows not implemented and prompts to continue", async () => {
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.BasicFix);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
      });
      mockIsCancelled.mockReturnValue(false);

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
      const { runMainMenuLoop, MainMenuAction } =
        await import("../../../../src/cli/prompts/main-menu.js");
      const mockContext = createMockCliContext();

      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve(MainMenuAction.AiFix);
        if (callCount === 2) return Promise.resolve("continue");
        if (callCount === 3) return Promise.resolve(MainMenuAction.Exit);
        return Promise.resolve(MainMenuAction.Exit);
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
        return Promise.resolve(MainMenuAction.Exit);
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
        return Promise.resolve(MainMenuAction.Exit);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Configuration");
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
        return Promise.resolve(MainMenuAction.Exit);
      });
      mockIsCancelled.mockReturnValue(false);

      await runMainMenuLoop(mockContext);

      expect(mockContext.output.heading).toHaveBeenCalledWith("Help & Documentation");
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });
  });
});
