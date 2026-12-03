import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createMockCliContext,
  createTestPermissionPromptRequest,
} from "../../../helpers/fixtures.js";

vi.mock("@clack/prompts", () => ({
  select: vi.fn().mockResolvedValue("option1"),
  text: vi.fn().mockResolvedValue("test"),
  confirm: vi.fn().mockResolvedValue(true),
  isCancel: vi.fn().mockReturnValue(false),
  intro: vi.fn(),
  outro: vi.fn(),
}));

const mockPromptConfirm = vi.fn().mockResolvedValue(true);
const mockPromptSelect = vi.fn().mockResolvedValue("continue");
const mockIsCancelled = vi.fn().mockReturnValue(false);

vi.mock("../../../../src/cli/prompts/base.js", () => ({
  promptConfirm: mockPromptConfirm,
  promptSelect: mockPromptSelect,
  isCancelled: mockIsCancelled,
  CANCELLED: Symbol("cancelled"),
}));

const { CANCELLED } = await import("../../../../src/cli/prompts/base.js");

describe("Permission Prompts", () => {
  const mockContext = createMockCliContext();
  const mockSettings = mockContext.permissions;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPromptConfirm.mockResolvedValue(true);
    mockPromptSelect.mockResolvedValue("continue");
    mockIsCancelled.mockReturnValue(false);
  });

  describe("promptPermission", () => {
    it("returns granted: false when cancellationToken is missing", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      const result = await promptPermission(
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "Test" }),
        mockContext.output,
        undefined,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: false when cancellation is requested", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      const { createTestCancellationToken } = await import("../../../helpers/fixtures.js");
      const token = createTestCancellationToken();
      token.cancel();
      const result = await promptPermission(
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "Test" }),
        mockContext.output,
        token,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: true when operation is allowed by settings", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      const settings = { ...mockSettings, allowFileModification: true };
      const result = await promptPermission(
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "Test" }),
        mockContext.output,
        mockContext.cancellationToken,
        settings,
      );

      expect(result).toEqual({ granted: true });
    });

    it("prompts user for permission when not allowed by settings", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(true);
      mockIsCancelled.mockReturnValue(false);

      const result = await promptPermission(
        createTestPermissionPromptRequest({
          operation: "modify-file",
          reason: "Need to modify file",
        }),
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: true });
      expect(mockContext.output.heading).toHaveBeenCalledWith("Permission Required");
      expect(mockContext.output.warning).toHaveBeenCalledWith("Operation: modify-file");
      expect(mockContext.output.info).toHaveBeenCalledWith("Reason: Need to modify file");
      expect(mockPromptConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Allow this operation?",
          initialValue: false,
        }),
        mockContext.output,
        mockContext.cancellationToken,
      );
    });

    it("shows affected resources when provided", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(true);
      mockIsCancelled.mockReturnValue(false);

      await promptPermission(
        createTestPermissionPromptRequest({
          operation: "modify-file",
          reason: "Test",
          affectedResources: ["file1.txt", "file2.txt"],
        }),
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(mockContext.output.info).toHaveBeenCalledWith("Affected resources:");
      expect(mockContext.output.muted).toHaveBeenCalledWith("  • file1.txt");
      expect(mockContext.output.muted).toHaveBeenCalledWith("  • file2.txt");
    });

    it("shows reversible and denial consequences when provided", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(true);
      mockIsCancelled.mockReturnValue(false);

      await promptPermission(
        createTestPermissionPromptRequest({
          operation: "modify-file",
          reason: "Test",
          reversible: true,
          denialConsequences: "Operation will not complete",
        }),
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(mockContext.output.info).toHaveBeenCalledWith("Reversible: Yes");
      expect(mockContext.output.warning).toHaveBeenCalledWith(
        "If denied: Operation will not complete",
      );
    });

    it("returns granted: false when user cancels", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(CANCELLED);
      mockIsCancelled.mockReturnValue(true);

      const result = await promptPermission(
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "Test" }),
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: false when user denies", async () => {
      const { promptPermission } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(false);
      mockIsCancelled.mockReturnValue(false);

      const result = await promptPermission(
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "Test" }),
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });
  });

  describe("promptPermissions", () => {
    it("prompts for multiple permissions and stops on first denial", async () => {
      const { promptPermissions } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      mockIsCancelled.mockReturnValue(false);

      const requests = [
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "First" }),
        createTestPermissionPromptRequest({ operation: "execute-command", reason: "Second" }),
      ];

      const result = await promptPermissions(
        requests,
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(result.size).toBe(2);
      expect(result.get("modify-file")).toEqual({ granted: true });
      expect(result.get("execute-command")).toEqual({ granted: false });
    });

    it("stops early when permission is denied", async () => {
      const { promptPermissions } = await import("../../../../src/cli/prompts/permissions.js");
      mockPromptConfirm.mockResolvedValue(false);
      mockIsCancelled.mockReturnValue(false);

      const requests = [
        createTestPermissionPromptRequest({ operation: "modify-file", reason: "First" }),
        createTestPermissionPromptRequest({ operation: "execute-command", reason: "Second" }),
      ];

      const result = await promptPermissions(
        requests,
        mockContext.output,
        mockContext.cancellationToken,
        mockSettings,
      );

      expect(result.size).toBe(1);
      expect(mockPromptConfirm).toHaveBeenCalledTimes(1);
    });
  });

  describe("showPermissionSummary", () => {
    it("shows permission summary", async () => {
      const { showPermissionSummary } = await import("../../../../src/cli/prompts/permissions.js");
      showPermissionSummary(mockSettings, mockContext.output);

      expect(mockContext.output.summary).toHaveBeenCalledWith({
        title: "Current Permission Settings",
        items: {
          "File modification": "Denied",
          "Command execution": "Denied",
          "Network access": "Denied",
          "AI transmission": "Denied",
        },
      });
    });
  });

  describe("promptPermissionConfiguration", () => {
    it("shows current permissions and info message", async () => {
      const { promptPermissionConfiguration } =
        await import("../../../../src/cli/prompts/permissions.js");
      mockPromptSelect.mockResolvedValue("continue");
      mockIsCancelled.mockReturnValue(false);

      const result = await promptPermissionConfiguration(
        mockSettings,
        mockContext.output,
        mockContext.cancellationToken,
      );

      expect(result).toBe(mockSettings);
      expect(mockContext.output.heading).toHaveBeenCalledWith("Permission Configuration");
      expect(mockContext.output.warning).toHaveBeenCalledWith(
        expect.stringContaining("Permission changes require editing deplix.config.json"),
      );
      expect(mockContext.output.info).toHaveBeenCalledWith(
        expect.stringContaining("interactive editor will be implemented in a later phase"),
      );
    });
  });
});
