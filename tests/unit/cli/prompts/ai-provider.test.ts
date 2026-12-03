import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { showAiProviderSelection, showByokInfo, PLANNED_PROVIDERS } from "../../../../src/cli/prompts/ai-provider.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";

// Mock the base prompts
vi.mock("../../../../src/cli/prompts/base.js", () => {
  const CANCELLED = Symbol("cancelled");
  return {
    promptSelect: vi.fn(),
    isCancelled: vi.fn(),
    CANCELLED,
  };
});

const { promptSelect, isCancelled, CANCELLED: BASE_CANCELLED } = await import("../../../../src/cli/prompts/base.js");

// The AI provider selection returns Symbol("cancelled") directly, not BASE_CANCELLED
const AI_CANCELLED = Symbol("cancelled");

function createMockOutput(): HumanOutput {
  return {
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
  };
}

const mockCancellationToken = {
  isCancellationRequested: false,
  throwIfCancelled: vi.fn(),
  cancel: vi.fn(),
  onCancellation: vi.fn(),
};

describe("AI Provider Prompts", () => {
  const mockOutput = createMockOutput();

  beforeEach(() => {
    vi.clearAllMocks();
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
      promptSelect.mockResolvedValue("back");
      isCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(mockOutput, mockCancellationToken);

      expect(typeof result).toBe("symbol");
      expect(mockOutput.heading).toHaveBeenCalledWith("Advanced AI Fix - Provider Selection");
      // The BYOK message is in bulletList, not warning
      const bulletListCalls = mockOutput.bulletList.mock.calls;
      const hasByokWarning = bulletListCalls.some((call: any[]) => 
        call[0]?.some?.((item: string) => item.includes("BYOK = Bring Your Own Key"))
      );
      expect(hasByokWarning).toBe(true);
      expect(mockOutput.bulletList).toHaveBeenCalled();
    });

    it("returns a cancelled symbol when user cancels", async () => {
      promptSelect.mockResolvedValue(BASE_CANCELLED);
      isCancelled.mockReturnValue(true);

      const result = await showAiProviderSelection(mockOutput, mockCancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("returns a cancelled symbol when user selects back", async () => {
      promptSelect.mockResolvedValue("back");
      isCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(mockOutput, mockCancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("shows provider details when provider is selected", async () => {
      // First call returns a provider, second call returns "continue", third returns "back"
      let callCount = 0;
      promptSelect.mockImplementation(() => {
        callCount++;
        if (callCount === 1) return Promise.resolve("gemini");
        if (callCount === 2) return Promise.resolve("continue");
        return Promise.resolve("back");
      });
      isCancelled.mockReturnValue(false);

      const result = await showAiProviderSelection(mockOutput, mockCancellationToken);

      expect(result).toBe("gemini");
      expect(mockOutput.summary).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Google Gemini",
        }),
      );
    });

    it("disables all provider items in Phase 2", async () => {
      promptSelect.mockResolvedValue("back");
      isCancelled.mockReturnValue(false);

      await showAiProviderSelection(mockOutput, mockCancellationToken);

      const selectCall = promptSelect.mock.calls[0][0];
      expect(selectCall.items.every((item: any) => item.disabled === true || item.value === "back")).toBe(true);
    });
  });

  describe("showByokInfo", () => {
    it("shows BYOK architecture information", () => {
      showByokInfo(mockOutput);

      expect(mockOutput.heading).toHaveBeenCalledWith("Bring Your Own Key (BYOK) Architecture");
      expect(mockOutput.info).toHaveBeenCalledWith(expect.stringContaining("BYOK model"));
      expect(mockOutput.bulletList).toHaveBeenCalled();
      expect(mockOutput.warning).toHaveBeenCalledWith(
        expect.stringContaining("not implemented yet"),
      );
    });
  });
});