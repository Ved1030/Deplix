import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { promptSelect, promptText, promptConfirm, isCancelled, CANCELLED, handleCancellation } from "../../../../src/cli/prompts/base.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";

// Mock @clack/prompts
vi.mock("@clack/prompts", () => ({
  select: vi.fn(),
  text: vi.fn(),
  confirm: vi.fn(),
  isCancel: vi.fn(),
}));

const { select, text, confirm, isCancel } = await import("@clack/prompts");

// Mock cancellation utilities
vi.mock("../../../../src/cli/utils/cancellation.js", () => ({
  isCancellationError: vi.fn(),
}));

const { isCancellationError } = await import("../../../../src/cli/utils/cancellation.js");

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

describe("Prompt Base", () => {
  const mockOutput = createMockOutput();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("promptSelect", () => {
    it("returns selected value", async () => {
      select.mockResolvedValue("option1");
      isCancel.mockReturnValue(false);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [
            { label: "Option 1", value: "option1" },
            { label: "Option 2", value: "option2" },
          ],
        },
        mockOutput,
      );

      expect(result).toBe("option1");
      expect(select).toHaveBeenCalledWith({
        message: "Select an option",
        options: [
          { value: "option1", label: "Option 1", hint: undefined, disabled: undefined },
          { value: "option2", label: "Option 2", hint: undefined, disabled: undefined },
        ],
      });
    });

    it("returns CANCELLED when user cancels", async () => {
      select.mockResolvedValue(Symbol("cancel"));
      isCancel.mockReturnValue(true);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [{ label: "Option 1", value: "option1" }],
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      select.mockRejectedValue(new Error("Cancelled"));
      isCancel.mockReturnValue(false);
      isCancellationError.mockReturnValue(true);

      const result = await promptSelect(
        {
          message: "Select an option",
          items: [{ label: "Option 1", value: "option1" }],
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("includes hint and disabled in options", async () => {
      select.mockResolvedValue("option1");
      isCancel.mockReturnValue(false);

      await promptSelect(
        {
          message: "Select an option",
          items: [
            { label: "Option 1", value: "option1", hint: "First option" },
            { label: "Option 2", value: "option2", disabled: true },
          ],
          initialValue: "option1",
        },
        mockOutput,
      );

      expect(select).toHaveBeenCalledWith({
        message: "Select an option",
        options: [
          { value: "option1", label: "Option 1", hint: "First option", disabled: undefined },
          { value: "option2", label: "Option 2", hint: undefined, disabled: true },
        ],
        initialValue: "option1",
      });
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const cancellationToken = {
        isCancellationRequested: true,
        throwIfCancelled: vi.fn(() => { throw new Error("Cancelled"); }),
      };

      await expect(
        promptSelect(
          {
            message: "Select an option",
            items: [{ label: "Option 1", value: "option1" }],
          },
          mockOutput,
          cancellationToken,
        ),
      ).rejects.toThrow("Cancelled");
    });
  });

  describe("promptText", () => {
    it("returns entered text", async () => {
      text.mockResolvedValue("user input");
      isCancel.mockReturnValue(false);

      const result = await promptText(
        {
          message: "Enter text",
          placeholder: "Type here",
          defaultValue: "default",
        },
        mockOutput,
      );

      expect(result).toBe("user input");
      expect(text).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Enter text",
          placeholder: "Type here",
          defaultValue: "default",
        }),
      );
    });

    it("returns CANCELLED when user cancels", async () => {
      text.mockResolvedValue(Symbol("cancel"));
      isCancel.mockReturnValue(true);

      const result = await promptText(
        {
          message: "Enter text",
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      text.mockRejectedValue(new Error("Cancelled"));
      isCancel.mockReturnValue(false);
      isCancellationError.mockReturnValue(true);

      const result = await promptText(
        {
          message: "Enter text",
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("calls validate function", async () => {
      text.mockResolvedValue("valid input");
      isCancel.mockReturnValue(false);

      const validate = vi.fn().mockReturnValue(undefined);

      await promptText(
        {
          message: "Enter text",
          validate,
        },
        mockOutput,
      );

      // The validate function is wrapped internally, verify the call was made with validate
      expect(text).toHaveBeenCalledWith(
        expect.objectContaining({
          validate: expect.any(Function),
        }),
      );
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const cancellationToken = {
        isCancellationRequested: true,
        throwIfCancelled: vi.fn(() => { throw new Error("Cancelled"); }),
      };

      await expect(
        promptText(
          {
            message: "Enter text",
          },
          mockOutput,
          cancellationToken,
        ),
      ).rejects.toThrow("Cancelled");
    });
  });

  describe("promptConfirm", () => {
    it("returns true when confirmed", async () => {
      confirm.mockResolvedValue(true);
      isCancel.mockReturnValue(false);

      const result = await promptConfirm(
        {
          message: "Confirm?",
          initialValue: false,
        },
        mockOutput,
      );

      expect(result).toBe(true);
    });

    it("returns false when denied", async () => {
      confirm.mockResolvedValue(false);
      isCancel.mockReturnValue(false);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockOutput,
      );

      expect(result).toBe(false);
    });

    it("returns CANCELLED when user cancels", async () => {
      confirm.mockResolvedValue(Symbol("cancel"));
      isCancel.mockReturnValue(true);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("returns CANCELLED when cancellation error is thrown", async () => {
      confirm.mockRejectedValue(new Error("Cancelled"));
      isCancel.mockReturnValue(false);
      isCancellationError.mockReturnValue(true);

      const result = await promptConfirm(
        {
          message: "Confirm?",
        },
        mockOutput,
      );

      expect(result).toBe(CANCELLED);
    });

    it("throws if cancellationToken is cancelled before prompt", async () => {
      const cancellationToken = {
        isCancellationRequested: true,
        throwIfCancelled: vi.fn(() => { throw new Error("Cancelled"); }),
      };

      await expect(
        promptConfirm(
          {
            message: "Confirm?",
          },
          mockOutput,
          cancellationToken,
        ),
      ).rejects.toThrow("Cancelled");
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