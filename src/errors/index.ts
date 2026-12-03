import { redactSecrets } from "../security/secrets.js";

/** Machine-readable error codes used across Deplix. */
export type ErrorCode =
  | "INVALID_CONFIGURATION"
  | "INVALID_PROJECT_PATH"
  | "FILESYSTEM_ERROR"
  | "PERMISSION_DENIED"
  | "UNSUPPORTED_FEATURE"
  | "NOT_IMPLEMENTED"
  | "INVALID_INPUT"
  | "NOT_INITIALIZED";

/** Safe, serializable error information derived from an unknown thrown value. */
export interface SafeErrorInfo {
  /** Constructor name of the original error. */
  name: string;
  /** Machine-readable code, or "UNKNOWN" for non-Deplix errors. */
  code: ErrorCode | "UNKNOWN";
  /** Redacted human-readable message. */
  message: string;
}

/** Additional structured context attached to a Deplix error. */
export type ErrorDetails = Readonly<Record<string, unknown>>;

/** Construction options shared by all Deplix errors. */
export interface DeplixErrorOptions {
  code: ErrorCode;
  cause?: unknown;
  details?: ErrorDetails;
}

/** Base class for all errors raised intentionally by Deplix. */
export class DeplixError extends Error {
  readonly code: ErrorCode;
  readonly details?: ErrorDetails;

  constructor(message: string, options: DeplixErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code;
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

interface SpecializedErrorOptions {
  cause?: unknown;
  details?: ErrorDetails;
}

function toBaseOptions(code: ErrorCode, options: SpecializedErrorOptions): DeplixErrorOptions {
  const base: { code: ErrorCode; cause?: unknown; details?: ErrorDetails } = { code };
  if (options.cause !== undefined) base.cause = options.cause;
  if (options.details !== undefined) base.details = options.details;
  return base;
}

/** Raised when configuration is missing required data or fails validation. */
export class InvalidConfigurationError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("INVALID_CONFIGURATION", options));
  }
}

/** Raised when a project path is missing, not a directory, or inaccessible. */
export class InvalidProjectPathError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("INVALID_PROJECT_PATH", options));
  }
}

/** Raised when a filesystem operation fails unexpectedly. */
export class FilesystemError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("FILESYSTEM_ERROR", options));
  }
}

/** Raised when an operation is denied by the active permission policy. */
export class PermissionDeniedError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("PERMISSION_DENIED", options));
  }
}

/** Raised when a requested capability is not supported by this build. */
export class UnsupportedFeatureError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("UNSUPPORTED_FEATURE", options));
  }
}

/** Raised when a capability is planned but not implemented in this phase. */
export class FeatureNotImplementedError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("NOT_IMPLEMENTED", options));
  }
}

/** Raised when caller-supplied input is malformed. */
export class InvalidInputError extends DeplixError {
  constructor(message: string, options: SpecializedErrorOptions = {}) {
    super(message, toBaseOptions("INVALID_INPUT", options));
  }
}

/** Type guard for any Deplix error. */
export function isDeplixError(error: unknown): error is DeplixError {
  return error instanceof DeplixError;
}

function safeMessage(error: Error): string {
  try {
    return String(error.message);
  } catch {
    return "[unserializable error message]";
  }
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return "[unserializable error]";
  }
}

/**
 * Converts an unknown thrown value into safe, serializable information. Raw
 * causes, details and stacks are intentionally excluded. Messages are passed
 * through pattern-based redaction before being returned.
 */
export function toErrorInfo(error: unknown): SafeErrorInfo {
  if (error instanceof DeplixError) {
    return {
      name: error.name,
      code: error.code,
      message: redactSecrets(safeMessage(error)),
    };
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      code: "UNKNOWN",
      message: redactSecrets(safeMessage(error)),
    };
  }

  return {
    name: "UnknownError",
    code: "UNKNOWN",
    message: redactSecrets(safeString(error)),
  };
}
