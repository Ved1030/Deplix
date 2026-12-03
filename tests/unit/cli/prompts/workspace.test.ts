import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { promptWorkspace } from "../../../../src/cli/prompts/workspace.js";
import type { CliContext } from "../../../../src/cli/context.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";

// Mock the base prompts
vi.mock("../../../../src/cli/prompts/base.js", () => {
  const CANCELLED = Symbol("cancelled");
  return {
    promptSelect: vi.fn(),
    promptText: vi.fn(),
    isCancelled: vi.fn(),
    CANCELLED,
  };
});

const { promptSelect, promptText, isCancelled, CANCELLED: BASE_CANCELLED } = await import("../../../../src/cli/prompts/base.js");

function createMockContext(overrides: Partial<CliContext> = {}): CliContext {
  return {
    workspace: "/test/project",
    sdk: {} as any,
    config: {} as any,
    terminal: {} as any,
    output: {
      heading: vi.fn(),
      muted: vi.fn(),
      info: vi.fn(),
    } as any,
    logger: {} as any,
    interactionMode: "interactive",
    cancellationToken: {
      isCancellationRequested: false,
      throwIfCancelled: vi.fn(),
      cancel: vi.fn(),
      onCancellation: vi.fn(),
    },
    permissions: {} as any,
    version: "0.1.0",
    isInitialized: true,
    initialize: vi.fn().mockResolvedValue(undefined),
    changeWorkspace: vi.fn().mockResolvedValue(undefined),
    setInteractionMode: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe("Workspace Prompts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("promptWorkspace", () => {
    it("prompts for workspace selection and returns current", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue("current");
      isCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockCancellationToken);

      expect(result).toBe("/test/project");
      expect(mockContext.output.heading).toHaveBeenCalledWith("Select Workspace");
      expect(mockContext.output.info).toHaveBeenCalledWith("Current workspace: /test/project");
    });

    it("returns a cancelled symbol when user cancels selection", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue(BASE_CANCELLED);
      isCancelled.mockReturnValue(true);

      const result = await promptWorkspace(mockContext, mockCancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("returns a cancelled symbol when user selects back", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue("back");
      isCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockCancellationToken);

      expect(typeof result).toBe("symbol");
    });

    it("prompts for path when user selects enter", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue("enter");
      promptText.mockResolvedValue("/new/path");
      isCancelled.mockReturnValue(false);

      const result = await promptWorkspace(mockContext, mockCancellationToken);

      expect(result).toBe("/new/path");
      expect(promptText).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Enter project directory path:",
        }),
        mockContext.output,
        mockCancellationToken,
      );
    });

    it("returns a cancelled symbol when path entry is cancelled", async () => {
      const mockContext = createMockContext();
      const mockCancellationToken = mockContext.cancellationToken;

      promptSelect.mockResolvedValue("enter");
      promptText.mockResolvedValue(BASE_CANCELLED);
      isCancelled.mockReturnValue(true);

      const result = await promptWorkspace(mockContext, mockCancellationToken);

      expect(typeof result).toBe("symbol");
    });
  });
});