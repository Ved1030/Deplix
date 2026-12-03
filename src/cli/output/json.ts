import { redactSensitiveFields } from "../../security/secrets.js";

/** JSON response schema version. */
export const JSON_SCHEMA_VERSION = 1;

/** Standard JSON response envelope. */
export interface JsonResponse<T = unknown> {
  /** Schema version for compatibility. */
  schemaVersion: number;
  /** Command that produced this response. */
  command: string;
  /** Whether the operation succeeded. */
  success: boolean;
  /** Response data (present on success). */
  data?: T;
  /** Error information (present on failure). */
  error?: JsonError;
  /** Optional metadata. */
  meta?: Record<string, unknown>;
}

/** Error information in JSON response. */
export interface JsonError {
  /** Error code. */
  code: string;
  /** Human-readable error message. */
  message: string;
  /** Optional structured details. */
  details?: Record<string, unknown>;
}

/** Creates a successful JSON response. */
export function createJsonResponse<T>(
  command: string,
  data: T,
  meta?: Record<string, unknown>,
): JsonResponse<T> {
  const response: JsonResponse<T> = {
    schemaVersion: JSON_SCHEMA_VERSION,
    command,
    success: true,
    data,
  };
  if (meta !== undefined) response.meta = meta;
  return response;
}

/** Creates an error JSON response. */
export function createJsonErrorResponse(
  command: string,
  code: string,
  message: string,
  details?: Record<string, unknown>,
  meta?: Record<string, unknown>,
): JsonResponse<never> {
  const error: JsonError = { code, message };
  if (details !== undefined) error.details = details;

  const response: JsonResponse<never> = {
    schemaVersion: JSON_SCHEMA_VERSION,
    command,
    success: false,
    error,
  };
  if (meta !== undefined) response.meta = meta;
  return response;
}

/** Creates a "not implemented" JSON response. */
export function createNotImplementedResponse(
  command: string,
  feature: string,
  plannedPhase?: string,
): JsonResponse<{ feature: string; plannedPhase?: string }> {
  const data: { feature: string; plannedPhase?: string } = { feature };
  if (plannedPhase !== undefined) data.plannedPhase = plannedPhase;
  return createJsonResponse(command, data, {
    notImplemented: true,
    message: `${feature} is not implemented yet.${plannedPhase ? ` Planned for ${plannedPhase}.` : ""}`,
  });
}

/** Creates a "permission denied" JSON response. */
export function createPermissionDeniedResponse(
  command: string,
  operation: string,
): JsonResponse<never> {
  return createJsonErrorResponse(
    command,
    "PERMISSION_DENIED",
    `The operation "${operation}" is not permitted by the current security policy.`,
    { operation },
  );
}

/** Creates an "invalid input" JSON response. */
export function createInvalidInputResponse(
  command: string,
  message: string,
  details?: Record<string, unknown>,
): JsonResponse<never> {
  return createJsonErrorResponse(command, "INVALID_INPUT", message, details);
}

/** Creates an "invalid configuration" JSON response. */
export function createInvalidConfigResponse(
  command: string,
  message: string,
  details?: Record<string, unknown>,
): JsonResponse<never> {
  return createJsonErrorResponse(command, "INVALID_CONFIGURATION", message, details);
}

/** Creates an "invalid project path" JSON response. */
export function createInvalidProjectPathResponse(
  command: string,
  message: string,
  details?: Record<string, unknown>,
): JsonResponse<never> {
  return createJsonErrorResponse(command, "INVALID_PROJECT_PATH", message, details);
}

/** Serializes a JSON response to a string, redacting sensitive fields. */
export function serializeJsonResponse<T>(response: JsonResponse<T>): string {
  const sanitized = redactSensitiveFields(response as unknown as Record<string, unknown>);
  return JSON.stringify(sanitized, null, 2);
}

/** Outputs a JSON response to stdout. */
export function outputJsonResponse<T>(response: JsonResponse<T>): void {
  process.stdout.write(`${serializeJsonResponse(response)}\n`);
}
