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

// Use vi.hoisted to avoid hoisting issues with vi.mock factory
const { mockPromptSelect, mockIsCancelled } = vi.hoisted(() => {
  return {
    mockPromptSelect: vi.fn().mockResolvedValue("back"),
    mockIsCancelled: vi.fn().mockReturnValue(false),
  };
});

vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptSelect: mockPromptSelect,
  isCancelled: mockIsCancelled,
  CANCELLED: Symbol("cancelled"),
}));

// Static imports after mocks
import {
  showAiProviderSelection,
  showByokInfo,
  PLANNED_PROVIDERS,
} from "../../../../src/cli/prompts/ai-provider.js";
const { CANCELLED } = await import("../../../../src/cli/prompts/base.js");

describe("AI Provider Prompts", () => {
  const mockContext = createMockCliContext();

  beforeEach(() => {
    vi.clearAllMocks();
    mockPromptSelect.mockResolvedValue("back");
    mockIsCancelled.mockReturnValue(false);
  });

  describe("PLANNED_PROVIDERS", () => {
    it("contains all expected providers", () => {
      expect(PLANNED_PROVIDERS).toHaveLength(6);
      expect(PLANNED_PROVIDERS.map((p) => p.id)).toEqual([
        "gemini",
        "groq",
        "openrouter",
        "openai",
        "anthropic",
        "ollama",
      ]);
    });

    it("has correct metadata for each provider", () => {
      expect(PLANNED_PROVIDERS[0]).toEqual({
        id: "gemini",
        name: "Google Gemini",
        description: "Google's multimodal AI models with generous free tier",
        requiresApiKey: true,
        localOnly: false,
        website: "https://ai.google.dev/",
      });

      expect(PLANNED_PROVIDERS[5]).toEqual({
        id: "ollama",
        name: "Ollama (Local)",
        description: "Run LLMs locally on your machine (no API key needed)",
        requiresApiKey: false,
        localOnly: true,
        website: "https://ollama.ai/",
      });
    });
  });

  describe("showAiProviderSelection", () => {
    it("shows heading, warning and bullet list", async () => {
      mockPromptSelect.mockResolvedValue("back");
      mockIsCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(
        mockContext.output,
        mockContext.cancellationToken,
      );

      expect(typeof result).toBe("symbol");
      expect(mockContext.output.heading).toHaveBeenCalledWith(
        "Advanced AI Fix - Provider Selection",
      );
      const bulletListMock = mockContext.output.bulletList as ReturnType<typeof vi.fn>;
      const bulletListCalls = bulletListMock.mock.calls;
      const hasByokWarning = bulletListCalls.some((call: unknown[]) =>
        (call[0] as string[])?.some?.((item: string) => item.includes("BYOK = Bring Your Own Key")),
      );
      expect(hasByokWarning).toBe(true);
      expect(mockContext.output.bulletList).toHaveBeenCalled();
    });

    it("returns a cancelled symbol when user cancels", async () => {
      mockPromptSelect.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      const result = await showAiProviderSelection(
        mockContext.output,
        mockContext.cancellationToken,
      );

      expect(typeof result).toBe("symbol");
    });

    it("returns a cancelled symbol when user selects back", async () => {
      mockPromptSelect.mockResolvedValue("back");
      mockIsCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(
        mockContext.output,
        mockContext.cancellationToken,
      );

      expect(typeof result).toBe("symbol");
    });

    it("shows provider details when provider is selected", async () => {
      let callCount = 0;
      mockPromptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve("gemini");
        if (callCount === 2) return Promise.resolve("continue");
        return Promise.resolve("back");
      });
      mockIsCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(
        mockContext.output,
        mockContext.cancellationToken,
      );

      expect(result).toBe("gemini");
      expect(mockContext.output.summary).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Google Gemini",
        }),
      );
    });

    it("disables all provider items in Phase 2", async () => {
      mockPromptSelect.mockResolvedValue("back");
      mockIsCancelled.mockReturnValue(false);

      await showAiProviderSelection(mockContext.output, mockContext.cancellationToken);

      const selectCall = mockPromptSelect.mock.calls[0]?.[0];
      expect(selectCall).toBeDefined();
      if (selectCall) {
        expect(
          selectCall.items.every(
            (item: { disabled?: boolean; value: string }) =>
              item.disabled === true || item.value === "back",
          ),
        ).toBe(true);
      }
    });
  });

  describe("showByokInfo", () => {
    it("shows BYOK architecture information", () => {
      showByokInfo(mockContext.output);

      expect(mockContext.output.heading).toHaveBeenCalledWith(
        "Bring Your Own Key (BYOK) Architecture",
      );
      expect(mockContext.output.info).toHaveBeenCalledWith(expect.stringContaining("BYOK model"));
      expect(mockContext.output.bulletList).toHaveBeenCalled();
      expect(mockContext.output.warning).toHaveBeenCalledWith(
        expect.stringContaining("not implemented yet"),
      );
    });
  });
});
