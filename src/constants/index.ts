import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * Reads the package version from package.json at runtime so there is a single
 * source of truth for the product version. This module is the only place that
 * resolves the version; every other module imports {@link VERSION} from here.
 */
function resolveVersion(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    // When bundled, import.meta.url points inside dist/. Walk up to the package
    // root that contains package.json.
    let dir = here;
    for (let i = 0; i < 6; i += 1) {
      const candidate = path.join(dir, "package.json");
      try {
        const raw = readFileSync(candidate, "utf8");
        const parsed: unknown = JSON.parse(raw);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "version" in parsed &&
          typeof (parsed as { version: unknown }).version === "string"
        ) {
          return (parsed as { version: string }).version;
        }
      } catch {
        // keep walking up
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    // fall through to fallback
  }
  return "0.0.0";
}

/** Semantic version of the Deplix package. Single source of truth. */
export const VERSION = resolveVersion();

/** Human-facing product name. */
export const PRODUCT_NAME = "deplix";

/** npm package identifier. */
export const PACKAGE_NAME = "deplix";

/** Default project-level configuration filename. */
export const DEFAULT_CONFIG_FILENAME = "deplix.config.json";

/** Local Deplix state directory name (created only when explicitly needed). */
export const LOCAL_DIR_NAME = ".deplix";

/** Directories excluded from scanning by default. */
export const DEFAULT_IGNORED_DIRECTORIES: readonly string[] = [
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  ".turbo",
  ".deplix",
  ".DS_Store",
  ".venv",
  "venv",
  "env",
  ".env",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".tox",
];

/** Files excluded from scanning by default. */
export const DEFAULT_IGNORED_FILES: readonly string[] = [".DS_Store"];

/** Supported diagnostic severities. */
export const DIAGNOSTIC_SEVERITIES = ["critical", "error", "warning", "info"] as const;

/** Supported repair modes. */
export const REPAIR_MODES = ["basic", "ai"] as const;

/** AI provider identifiers supported by the planned provider layer. */
export const AI_PROVIDER_IDS = [
  "gemini",
  "groq",
  "openrouter",
  "openai",
  "anthropic",
  "ollama",
] as const;

/** Default timeout values (milliseconds). */
export const DEFAULT_TIMEOUTS = {
  /** Default per-operation timeout for filesystem / IO work. */
  operation: 15_000,
  /** Default timeout for a full scan (future). */
  scan: 120_000,
  /** Default timeout for an AI provider request (future). */
  aiRequest: 60_000,
} as const;

/** Maximum default file size (bytes) that utilities will read. */
export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024;

/** Default maximum total bytes to read during a scan. */
export const DEFAULT_MAX_TOTAL_BYTES_READ = 500 * 1024 * 1024;

/** CLI exit codes. */
export const EXIT_CODES = {
  success: 0,
  failure: 1,
  invalidInput: 2,
  notImplemented: 3,
} as const;

/** Default logger level for the public SDK (quiet by default). */
export const DEFAULT_SDK_LOG_LEVEL = "silent" as const;
