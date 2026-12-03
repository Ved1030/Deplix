import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { promptPermission, promptPermissions, showPermissionSummary, promptPermissionConfiguration } from "../../../../src/cli/prompts/permissions.js";
import type { HumanOutput } from "../../../../src/cli/output/human.js";
import type { PermissionSettings, PermissionRequest } from "../../../../src/types/index.js";

// Mock the base prompts
vi.mock("../../../../src/cli/prompts/base.js", () => {
  const CANCELLED = Symbol("cancelled");
  return {
    promptConfirm: vi.fn(),
    promptSelect: vi.fn(),
    isCancelled: vi.fn(),
    CANCELLED,
  };
});

const { promptConfirm, promptSelect, isCancelled, CANCELLED } = await import("../../../../src/cli/prompts/base.js");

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

function createMockSettings(): PermissionSettings {
  return {
    allowFileModification: false,
    allowCommandExecution: false,
    allowNetworkAccess: false,
    allowAiTransmission: false,
  };
}

describe("Permission Prompts", () => {
  const mockOutput = createMockOutput();
  const mockCancellationToken = {
    isCancellationRequested: false,
    throwIfCancelled: vi.fn(),
    cancel: vi.fn(),
    onCancellation: vi.fn(),
  };
  const mockSettings = createMockSettings();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("promptPermission", () => {
    it("returns granted: false when cancellationToken is missing", async () => {
      const result = await promptPermission(
        { operation: "modify-file", reason: "Test" },
        mockOutput,
        undefined,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: false when cancellation is requested", async () => {
      const token = { ...mockCancellationToken, isCancellationRequested: true };
      const result = await promptPermission(
        { operation: "modify-file", reason: "Test" },
        mockOutput,
        token,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: true when operation is allowed by settings", async () => {
      const settings = { ...mockSettings, allowFileModification: true };
      const result = await promptPermission(
        { operation: "modify-file", reason: "Test" },
        mockOutput,
        mockCancellationToken,
        settings,
      );

      expect(result).toEqual({ granted: true });
    });

    it("prompts user for permission when not allowed by settings", async () => {
      promptConfirm.mockResolvedValue(true);
      isCancelled.mockReturnValue(false);

      const result = await promptPermission(
        { operation: "modify-file", reason: "Need to modify file" },
        mockOutput,
        mockCancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: true });
      expect(mockOutput.heading).toHaveBeenCalledWith("Permission Required");
      expect(mockOutput.warning).toHaveBeenCalledWith("Operation: modify-file");
      expect(mockOutput.info).toHaveBeenCalledWith("Reason: Need to modify file");
      expect(promptConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Allow this operation?",
          initialValue: false,
        }),
        mockOutput,
        mockCancellationToken,
      );
    });

    it("shows affected resources when provided", async () => {
      promptConfirm.mockResolvedValue(true);
      isCancelled.mockReturnValue(false);

      await promptPermission(
        {
          operation: "modify-file",
          reason: "Test",
          affectedResources: ["file1.txt", "file2.txt"],
        },
        mockOutput,
        mockCancellationToken,
        mockSettings,
      );

      expect(mockOutput.info).toHaveBeenCalledWith("Affected resources:");
      expect(mockOutput.muted).toHaveBeenCalledWith("  • file1.txt");
      expect(mockOutput.muted).toHaveBeenCalledWith("  • file2.txt");
    });

    it("shows reversible and denial consequences when provided", async () => {
      promptConfirm.mockResolvedValue(true);
      isCancelled.mockReturnValue(false);

      await promptPermission(
        {
          operation: "modify-file",
          reason: "Test",
          reversible: true,
          denialConsequences: "Operation will not complete",
        },
        mockOutput,
        mockCancellationToken,
        mockSettings,
      );

      expect(mockOutput.info).toHaveBeenCalledWith("Reversible: Yes");
      expect(mockOutput.warning).toHaveBeenCalledWith("If denied: Operation will not complete");
    });

    it("returns granted: false when user cancels", async () => {
      promptConfirm.mockResolvedValue(CANCELLED);
      isCancelled.mockReturnValue(true);

      const result = await promptPermission(
        { operation: "modify-file", reason: "Test" },
        mockOutput,
        mockCancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });

    it("returns granted: false when user denies", async () => {
      promptConfirm.mockResolvedValue(false);
      isCancelled.mockReturnValue(false);

      const result = await promptPermission(
        { operation: "modify-file", reason: "Test" },
        mockOutput,
        mockCancellationToken,
        mockSettings,
      );

      expect(result).toEqual({ granted: false });
    });
  });

  describe("promptPermissions", () => {
    it("prompts for multiple permissions and stops on first denial", async () => {
      promptConfirm
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      isCancelled.mockReturnValue(false);

      const requests: Array<PermissionRequest & { reason: string }> = [
        { operation: "modify-file", reason: "First" },
        { operation: "execute-command", reason: "Second" },
      ];

      const result = await promptPermissions(requests, mockOutput, mockCancellationToken, mockSettings);

      expect(result.size).toBe(2);
      expect(result.get("modify-file")).toEqual({ granted: true });
      expect(result.get("execute-command")).toEqual({ granted: false });
    });

    it("stops early when permission is denied", async () => {
      promptConfirm.mockResolvedValue(false);
      isCancelled.mockReturnValue(false);

      const requests: Array<PermissionRequest & { reason: string }> = [
        { operation: "modify-file", reason: "First" },
        { operation: "execute-command", reason: "Second" },
      ];

      const result = await promptPermissions(requests, mockOutput, mockCancellationToken, mockSettings);

      expect(result.size).toBe(1);
      expect(promptConfirm).toHaveBeenCalledTimes(1);
    });
  });

  describe("showPermissionSummary", () => {
    it("shows permission summary", () => {
      showPermissionSummary(mockSettings, mockOutput);

      expect(mockOutput.summary).toHaveBeenCalledWith({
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
      promptSelect.mockResolvedValue("continue");
      isCancelled.mockReturnValue(false);

      const result = await promptPermissionConfiguration(mockSettings, mockOutput, mockCancellationToken);

      expect(result).toBe(mockSettings);
      expect(mockOutput.heading).toHaveBeenCalledWith("Permission Configuration");
      expect(mockOutput.warning).toHaveBeenCalledWith(
        expect.stringContaining("Permission changes require editing deplix.config.json"),
      );
      expect(mockOutput.info).toHaveBeenCalledWith(
        expect.stringContaining("interactive editor will be implemented in a later phase"),
      );
    });
  });
});