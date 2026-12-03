import { describe, expect, it } from "vitest";
import {
  createErrorResponse,
  handleInfoCommand,
  handleConfigShowCommand,
  handleConfigValidateCommand,
  FEATURE_AVAILABILITY,
} from "../../../src/cli/router.js";
import { createMockCliContext, createTempDir, removeTempDir } from "../../helpers/fixtures.js";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

describe("CLI Router Extended", () => {
  describe("FEATURE_AVAILABILITY", () => {
    it("contains all expected features", () => {
      expect(FEATURE_AVAILABILITY["scan"]).toEqual({ implemented: false, plannedPhase: "Phase 3" });
      expect(FEATURE_AVAILABILITY["basicFix"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 5",
      });
      expect(FEATURE_AVAILABILITY["diagnostics"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 4",
      });
      expect(FEATURE_AVAILABILITY["aiFix"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 9–10",
      });
      expect(FEATURE_AVAILABILITY["verify"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 6",
      });
      expect(FEATURE_AVAILABILITY["rollback"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 6",
      });
      expect(FEATURE_AVAILABILITY["infrastructureIntel"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 7",
      });
      expect(FEATURE_AVAILABILITY["environmentComparison"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 8",
      });
      expect(FEATURE_AVAILABILITY["aiIntegration"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 9–10",
      });
      expect(FEATURE_AVAILABILITY["securityHardening"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 11",
      });
      expect(FEATURE_AVAILABILITY["reporting"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 12",
      });
      expect(FEATURE_AVAILABILITY["cicdIntegration"]).toEqual({
        implemented: false,
        plannedPhase: "Phase 13",
      });
    });
  });

  describe("createErrorResponse", () => {
    it("handles error with code property", () => {
      const error = new Error("Test error") as Error & { code: string };
      error.code = "TEST_CODE";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("ERROR");
    });

    it("handles null error", () => {
      const response = createErrorResponse("test", null);
      expect(response.error?.code).toBe("UNKNOWN");
      expect(response.error?.message).toBe("null");
    });

    it("handles undefined error", () => {
      const response = createErrorResponse("test", undefined);
      expect(response.error?.code).toBe("UNKNOWN");
      expect(response.error?.message).toBe("undefined");
    });

    it("handles CancellationError by name", () => {
      const error = new Error("Cancelled") as Error & { code: string };
      error.name = "CancellationError";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("CANCELLED");
    });

    it("handles error with ERR_CANCELLED code", () => {
      const error = new Error("Cancelled") as Error & { code: string };
      error.code = "ERR_CANCELLED";
      const response = createErrorResponse("test", error);
      expect(response.error?.code).toBe("CANCELLED");
    });
  });

  describe("handleInfoCommand", () => {
    it("returns info with workspace path", async () => {
      const context = createMockCliContext();
      const result = await handleInfoCommand(context);
      expect(result.success).toBe(true);
      if (result.data && typeof result.data === "object") {
        const data = result.data as Record<string, unknown>;
        expect(data["workspace"]).toBe("/test/project");
      }
    });

    it("returns config source detection with config file", async () => {
      const tempDir = await createTempDir("deplix-config-test-");
      await writeFile(join(tempDir, "deplix.config.json"), "{}");

      const mockContext = createMockCliContext({
        workspace: tempDir,
      });

      const result = await handleInfoCommand(mockContext);
      expect(result.success).toBe(true);
      await removeTempDir(tempDir);
    });
  });

  describe("handleConfigShowCommand", () => {
    it("shows config with all sections", async () => {
      const context = createMockCliContext();
      const result = await handleConfigShowCommand(context);
      expect(result.success).toBe(true);
      if (result.data && typeof result.data === "object") {
        const data = result.data as Record<string, unknown>;
        expect(data["projectPath"]).toBeDefined();
        expect(data["permissions"]).toBeDefined();
      }
    });
  });

  describe("handleConfigValidateCommand", () => {
    it("validates config successfully", async () => {
      const context = createMockCliContext();
      const result = await handleConfigValidateCommand(context);
      expect(result.success).toBe(true);
      if (result.data && typeof result.data === "object") {
        const data = result.data as Record<string, unknown>;
        expect(data["valid"]).toBe(true);
      }
    });
  });
});
