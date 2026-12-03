import { describe, expect, it, vi, beforeEach } from "vitest";
import { createMockCliContext } from "../../../helpers/fixtures.js";

// Use vi.hoisted for all mocks to avoid hoisting issues
const { mockSelect, mockText, mockConfirm, mockIsCancel, mockIsCancellationError } = vi.hoisted(
  () => {
    const controller = new AbortController();
    return {
      mockSelect: vi.fn().mockResolvedValue("option1"),
      mockText: vi.fn().mockResolvedValue("user input"),
      mockConfirm: vi.fn().mockResolvedValue(true),
      mockIsCancel: vi.fn().mockReturnValue(false),
      mockIsCancellationError: vi.fn().mockReturnValue(false),
      mockCancellationToken: {
        isCancellationRequested: false,
        throwIfCancelled: vi.fn(),
        cancel: vi.fn(),
        onCancellation: vi.fn(),
        abortSignal: controller.signal,
      },
    };
  },
);

vi.mock("@clack/prompts", () => ({
  select: mockSelect,
  text: mockText,
  confirm: mockConfirm,
  isCancel: mockIsCancel,
}));

vi.mock("../../../../src/cli/utils/cancellation.js", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    isCancellationError: mockIsCancellationError,
  };
});

// Import after mocks
import {
  promptSelect,
  promptText,
  promptConfirm,
  isCancelled,
  CANCELLED,
  handleCancellation,
} from "../../../../src/cli/prompts/base.js";

describe("Prompt Base", () => {
  const mockContext = createMockCliContext();

  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockResolvedValue("option1");
    mockText.mockResolvedValue("user input");
    mockConfirm.mockResolvedValue(true);
    mockIsCancel.mockReturnValue(false);
    mockIsCancellationError.mockReturnValue(false);
  });

  describe("promptSelect", () => {
    it("returns selected value", async () => {
      mockSelect.mockResolvedValue("option1");
      mockIsCancel.mockReturnValue(false);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [
            { label: "Option 1", value: "option1" },
            { label: "Option 2", value: "option2" },
          ],
        },
        mockContext.output,
      );

      expect(result).toBe("option1");
      expect(mockSelect).toHaveBeenCalledWith({
        message: "Select an option",
        options: [
          { value: "option1", label: "Option 1", hint: undefined, disabled: undefined },
          { value: "option2", label: "Option 2", hint: undefined, disabled: undefined },
        ],
      });
    });

    it("returns CANCELLED when user cancels", async () => {
      mockSelect.mockResolvedValue(Symbol("cancel"));
      mockIsCancel.mockReturnValue(true);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [{ label: "Option 1", value: "option1" }],
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      mockSelect.mockRejectedValue(new Error("Cancelled"));
      mockIsCancel.mockReturnValue(false);
      mockIsCancellationError.mockReturnValue(true);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [{ label: "Option 1", value: "option1" }],
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("includes hint and disabled in options", async () => {
      mockSelect.mockResolvedValue("option1");
      mockIsCancel.mockReturnValue(false);

      await promptSelect(
        {
          message: "Select an option",
          items: [
            { label: "Option 1", value: "option1", hint: "First option" },
            { label: "Option 2", value: "option2", disabled: true },
          ],
          initialValue: "option1",
        },
        mockContext.output,
      );

      expect(mockSelect).toHaveBeenCalledWith({
        message: "Select an option",
        options: [
          { value: "option1", label: "Option 1", hint: "First option", disabled: undefined },
          { value: "option2", label: "Option 2", hint: undefined, disabled: true },
        ],
        initialValue: "option1",
      });
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const { createTestCancellationToken } = await import("../../../helpers/fixtures.js");
      const cancellationToken = createTestCancellationToken();
      cancellationToken.cancel();

      await expect(
        promptSelect(
          {
            message: "Select an option",
            items: [{ label: "Option 1", value: "option1" }],
          },
          mockContext.output,
          cancellationToken,
        ),
      ).rejects.toThrow("Operation cancelled");
    });
  });

  describe("promptText", () => {
    it("returns entered text", async () => {
      mockText.mockResolvedValue("user input");
      mockIsCancel.mockReturnValue(false);

      const result = await promptText(
        {
          message: "Enter text",
          placeholder: "Type here",
          defaultValue: "default",
        },
        mockContext.output,
      );

      expect(result).toBe("user input");
      expect(mockText).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Enter text",
          placeholder: "Type here",
          defaultValue: "default",
        }),
      );
    });

    it("returns CANCELLED when user cancels", async () => {
      mockText.mockResolvedValue(Symbol("cancel"));
      mockIsCancel.mockReturnValue(true);

      const result = await promptText(
        {
          message: "Enter text",
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      mockText.mockRejectedValue(new Error("Cancelled"));
      mockIsCancel.mockReturnValue(false);
      mockIsCancellationError.mockReturnValue(true);

      const result = await promptText(
        {
          message: "Enter text",
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("calls validate function", async () => {
      mockText.mockResolvedValue("valid input");
      mockIsCancel.mockReturnValue(false);

      const validate = vi.fn().mockReturnValue(undefined);

      await promptText(
        {
          message: "Enter text",
          validate,
        },
        mockContext.output,
      );

      expect(mockText).toHaveBeenCalledWith(
        expect.objectContaining({
          validate: expect.any(Function),
        }),
      );
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const { createTestCancellationToken } = await import("../../../helpers/fixtures.js");
      const cancellationToken = createTestCancellationToken();
      cancellationToken.cancel();

      await expect(
        promptText(
          {
            message: "Enter text",
          },
          mockContext.output,
          cancellationToken,
        ),
      ).rejects.toThrow("Operation cancelled");
    });
  });

  describe("promptConfirm", () => {
    it("returns true when confirmed", async () => {
      mockConfirm.mockResolvedValue(true);
      mockIsCancel.mockReturnValue(false);

      const result = await promptConfirm(
        {
          message: "Confirm?",
          initialValue: false,
        },
        mockContext.output,
      );

      expect(result).toBe(true);
    });

    it("returns false when denied", async () => {
      mockConfirm.mockResolvedValue(false);
      mockIsCancel.mockReturnValue(false);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockContext.output,
      );

      expect(result).toBe(false);
    });

    it("returns CANCELLED when user cancels", async () => {
      mockConfirm.mockResolvedValue(Symbol("cancel"));
      mockIsCancel.mockReturnValue(true);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      mockConfirm.mockRejectedValue(new Error("Cancelled"));
      mockIsCancel.mockReturnValue(false);
      mockIsCancellationError.mockReturnValue(true);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockContext.output,
      );

      expect(result).toBe(CANCELLED);
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const { createTestCancellationToken } = await import("../../../helpers/fixtures.js");
      const cancellationToken = createTestCancellationToken();
      cancellationToken.cancel();

      await expect(
        promptConfirm(
          {
            message: "Confirm?",
          },
          mockContext.output,
          cancellationToken,
        ),
      ).rejects.toThrow("Operation cancelled");
    });
  });

  describe("isCancelled", () => {
    it("returns true for CANCELLED symbol", () => {
      expect(isCancelled(CANCELLED)).toBe(true);
    });

    it("returns false for actual values", () => {
      expect(isCancelled("value")).toBe(false);
      expect(isCancelled(true)).toBe(false);
      expect(isCancelled(0)).toBe(false);
    });
  });

  describe("handleCancellation", () => {
    it("throws CancellationError for CANCELLED", () => {
      expect(() => handleCancellation(CANCELLED)).toThrow("Operation cancelled");
    });

    it("returns value for non-cancelled", () => {
      expect(handleCancellation("value")).toBe("value");
    });
  });
});
