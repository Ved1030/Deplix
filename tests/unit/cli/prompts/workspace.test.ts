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

const mockPromptSelect = vi.fn().mockResolvedValue("current");
const mockPromptText = vi.fn().mockResolvedValue("/new/path");
const mockIsCancelled = vi.fn().mockReturnValue(false);

vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptSelect: mockPromptSelect,
  promptText: mockPromptText,
  isCancelled: mockIsCancelled,
  CANCELLED: Symbol("cancelled"),
}));

const { CANCELLED } = await import("../../../../src/cli/prompts/base.js");

describe("Workspace Prompts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPromptSelect.mockResolvedValue("current");
    mockPromptText.mockResolvedValue("/new/path");
    mockIsCancelled.mockReturnValue(false);
  });

  describe("promptWorkspace", () => {
    it("prompts for workspace selection and returns current", async () => {
      const { promptWorkspace } = await import("../../../../src/cli/prompts/workspace.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue("current");
      mockIsCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockContext.cancellationToken);

      expect(result).toBe("/test/project");
      expect(mockContext.output.heading).toHaveBeenCalledWith("Select Workspace");
      expect(mockContext.output.info).toHaveBeenCalledWith("Current workspace: /test/project");
    });

    it("returns a cancelled symbol when user cancels selection", async () => {
      const { promptWorkspace } = await import("../../../../src/cli/prompts/workspace.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      const result = await promptWorkspace(mockContext, mockContext.cancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("returns a cancelled symbol when user selects back", async () => {
      const { promptWorkspace } = await import("../../../../src/cli/prompts/workspace.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue("back");
      mockIsCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockContext.cancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("prompts for path when user selects enter", async () => {
      const { promptWorkspace } = await import("../../../../src/cli/prompts/workspace.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue("enter");
      mockPromptText.mockResolvedValue("/new/path");
      mockIsCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockContext.cancellationToken);

      expect(result).toBe("/new/path");
      expect(mockPromptText).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Enter project directory path:",
        }),
        mockContext.output,
        mockContext.cancellationToken,
      );
    });

    it("returns a cancelled symbol when path entry is cancelled", async () => {
      const { promptWorkspace } = await import("../../../../src/cli/prompts/workspace.js");
      const mockContext = createMockCliContext();

      mockPromptSelect.mockResolvedValue("enter");
      mockPromptText.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      const result = await promptWorkspace(mockContext, mockContext.cancellationToken);

      expect(typeof result).toBe("symbol");
    });
  });
});
