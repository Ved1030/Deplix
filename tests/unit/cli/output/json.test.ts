import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  createJsonResponse,
  createJsonErrorResponse,
  createNotImplementedResponse,
  createPermissionDeniedResponse,
  createInvalidInputResponse,
  createInvalidConfigResponse,
  createInvalidProjectPathResponse,
  serializeJsonResponse,
  outputJsonResponse,
  JSON_SCHEMA_VERSION,
} from "../../../../src/cli/output/json.js";

describe("JSON Output", () => {
  const captured: string[] = [];

  beforeEach(() => {
    captured.length = 0;
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      captured.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("createJsonResponse", () => {
    it("creates successful response with data", () => {
      const response = createJsonResponse("test-command", { key: "value" });
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: true,
        data: { key: "value" },
      });
    });

    it("includes meta when provided", () => {
      const response = createJsonResponse("test-command", { key: "value" }, { meta: "data" });
      expect(response.meta).toEqual({ meta: "data" });
    });

    it("does not include meta when not provided", () => {
      const response = createJsonResponse("test-command", { key: "value" });
      expect(response.meta).toBeUndefined();
    });
  });

  describe("createJsonErrorResponse", () => {
    it("creates error response with code and message", () => {
      const response = createJsonErrorResponse("test-command", "ERROR_CODE", "Error message");
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: false,
        error: { code: "ERROR_CODE", message: "Error message" },
      });
    });

    it("includes details when provided", () => {
      const response = createJsonErrorResponse("test-command", "ERROR_CODE", "Error message", {
        detail: "info",
      });
      expect(response.error?.details).toEqual({ detail: "info" });
    });

    it("includes meta when provided", () => {
      const response = createJsonErrorResponse(
        "test-command",
        "ERROR_CODE",
        "Error message",
        undefined,
        { meta: "data" },
      );
      expect(response.meta).toEqual({ meta: "data" });
    });
  });

  describe("createNotImplementedResponse", () => {
    it("creates not implemented response", () => {
      const response = createNotImplementedResponse("test-command", "Feature Name", "Phase 3");
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: true,
        data: { feature: "Feature Name", plannedPhase: "Phase 3" },
        meta: {
          notImplemented: true,
          message: "Feature Name is not implemented yet. Planned for Phase 3.",
        },
      });
    });

    it("works without planned phase", () => {
      const response = createNotImplementedResponse("test-command", "Feature Name");
      expect(response.data).toEqual({ feature: "Feature Name" });
      expect(response.meta?.["message"]).toBe("Feature Name is not implemented yet.");
    });
  });

  describe("createPermissionDeniedResponse", () => {
    it("creates permission denied response", () => {
      const response = createPermissionDeniedResponse("test-command", "modify-file");
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: 'The operation "modify-file" is not permitted by the current security policy.',
          details: { operation: "modify-file" },
        },
      });
    });
  });

  describe("createInvalidInputResponse", () => {
    it("creates invalid input response", () => {
      const response = createInvalidInputResponse("test-command", "Invalid input", {
        field: "name",
      });
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: false,
        error: { code: "INVALID_INPUT", message: "Invalid input", details: { field: "name" } },
      });
    });

    it("works without details", () => {
      const response = createInvalidInputResponse("test-command", "Invalid input");
      expect(response.error?.details).toBeUndefined();
    });
  });

  describe("createInvalidConfigResponse", () => {
    it("creates invalid config response", () => {
      const response = createInvalidConfigResponse("test-command", "Invalid config", {
        issue: "logging",
      });
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: false,
        error: {
          code: "INVALID_CONFIGURATION",
          message: "Invalid config",
          details: { issue: "logging" },
        },
      });
    });
  });

  describe("createInvalidProjectPathResponse", () => {
    it("creates invalid project path response", () => {
      const response = createInvalidProjectPathResponse("test-command", "Invalid path", {
        path: "/bad",
      });
      expect(response).toEqual({
        schemaVersion: JSON_SCHEMA_VERSION,
        command: "test-command",
        success: false,
        error: { code: "INVALID_PROJECT_PATH", message: "Invalid path", details: { path: "/bad" } },
      });
    });
  });

  describe("serializeJsonResponse", () => {
    it("serializes response to JSON string", () => {
      const response = createJsonResponse("test", { key: "value" });
      const serialized = serializeJsonResponse(response);
      const parsed = JSON.parse(serialized);
      expect(parsed).toEqual(response);
    });

    it("redacts sensitive fields", () => {
      const response = createJsonResponse("test", { apiKey: "secret", password: "hunter2" });
      const serialized = serializeJsonResponse(response);
      expect(serialized).not.toContain("secret");
      expect(serialized).not.toContain("hunter2");
      expect(serialized).toContain("[REDACTED]");
    });
  });

  describe("outputJsonResponse", () => {
    it("writes JSON to stdout", () => {
      const response = createJsonResponse("test", { key: "value" });
      outputJsonResponse(response);
      expect(captured.join("")).toContain("test");
      expect(captured.join("")).toContain("key");
      expect(captured.join("")).toContain("value");
    });
  });

  describe("JSON_SCHEMA_VERSION", () => {
    it("is 1", () => {
      expect(JSON_SCHEMA_VERSION).toBe(1);
    });
  });
});
