import type { AiProviderConfig } from "./ai.js";

/** Logging verbosity levels, ordered from most to least verbose. */
export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

/** Logging preferences within a Deplix configuration. */
export interface LoggingConfig {
  /** Minimum level that will be emitted. */
  level: LogLevel;
  /** Whether ANSI colors may be used in output. */
  color: boolean;
}

/** Diagnostic-related configuration. */
export interface DiagnosticSettings {
  /** Categories to enable; omit to enable all. */
  enabledCategories?: string[];
  /** Directories to ignore in addition to defaults. */
  ignoreDirectories?: string[];
  /** Files to ignore in addition to defaults. */
  ignoreFiles?: string[];
}

/** Repair-related configuration. */
export interface RepairSettings {
  /** Preferred repair mode. */
  mode: "basic" | "ai";
  /** Whether repairs require approval before applying. */
  requireApproval: boolean;
}

/** Permission-related configuration. */
export interface PermissionSettings {
  /** Allow automatic source-code modifications. */
  allowFileModification: boolean;
  /** Allow execution of shell commands. */
  allowCommandExecution: boolean;
  /** Allow outbound network access. */
  allowNetworkAccess: boolean;
  /** Allow transmitting data to AI providers. */
  allowAiTransmission: boolean;
}

/**
 * Fully resolved, validated Deplix configuration.
 *
 * Precedence (highest to lowest):
 *   1. Explicit runtime options.
 *   2. Project-level deplix.config.json.
 *   3. Built-in defaults.
 */
export interface DeplixConfig {
  /** Absolute, normalized project root path. */
  projectPath: string;
  /** Logging preferences. */
  logging: LoggingConfig;
  /** Files and directories ignored during scans. */
  ignoredDirectories: string[];
  ignoredFiles: string[];
  /** Diagnostic settings. */
  diagnostics: DiagnosticSettings;
  /** Repair settings. */
  repairs: RepairSettings;
  /** Permission settings. */
  permissions: PermissionSettings;
  /** Optional future AI provider selection (no raw secrets). */
  ai?: AiProviderConfig;
}

/** Options accepted by the Deplix constructor / initializer. */
export interface DeplixOptions {
  /** Project root to operate on. Defaults to process.cwd(). */
  projectPath?: string;
  /** Explicit configuration overrides (highest precedence). */
  config?: PartialDeepConfig;
  /** Logging overrides. */
  logging?: Partial<LoggingConfig>;
}

/**
 * A deeply-partial configuration shape used for overrides and file contents
 * before validation fills in defaults.
 */
export interface PartialDeepConfig {
  logging?: Partial<LoggingConfig>;
  ignoredDirectories?: string[];
  ignoredFiles?: string[];
  diagnostics?: Partial<DiagnosticSettings>;
  repairs?: Partial<RepairSettings>;
  permissions?: Partial<PermissionSettings>;
  ai?: AiProviderConfig;
}
