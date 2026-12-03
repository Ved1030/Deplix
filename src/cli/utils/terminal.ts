import { env } from "node:process";
import { stdout, stderr } from "node:process";

/** Terminal color support levels. */
export enum ColorSupport {
  None = 0,
  Basic = 1,
  Ansi256 = 2,
  TrueColor = 3,
}

/** Terminal capability information. */
export interface TerminalCapabilities {
  /** Whether stdout is a TTY. */
  isTTY: boolean;
  /** Whether stderr is a TTY. */
  isStderrTTY: boolean;
  /** Terminal width in columns. */
  width: number;
  /** Terminal height in rows. */
  height: number;
  /** Color support level. */
  colorSupport: ColorSupport;
  /** Whether Unicode is reasonably supported. */
  unicodeSupport: boolean;
  /** Whether the terminal is likely a "dumb" terminal. */
  isDumb: boolean;
  /** Whether we're in a CI environment. */
  isCI: boolean;
  /** Whether NO_COLOR is set. */
  noColor: boolean;
  /** Whether FORCE_COLOR is set. */
  forceColor: boolean;
  /** The TERM environment variable value. */
  term: string | undefined;
  /** Detected terminal program (e.g., "vscode", "hyper", "iterm2"). */
  termProgram: string | undefined;
  /** Whether running on Windows. */
  isWindows: boolean;
}

/** Cached terminal capabilities. */
let cachedCapabilities: TerminalCapabilities | undefined;

/**
 * Detects terminal capabilities with sensible fallbacks.
 * Results are cached; call `resetTerminalCapabilities()` to force re-detection.
 */
export function detectTerminalCapabilities(): TerminalCapabilities {
  if (cachedCapabilities !== undefined) {
    return cachedCapabilities;
  }

  const isTTY = stdout.isTTY === true;
  const isStderrTTY = stderr.isTTY === true;
  const noColor = env["NO_COLOR"] !== undefined;
  const forceColor = env["FORCE_COLOR"] !== undefined;
  const term = env["TERM"];
  const termProgram = env["TERM_PROGRAM"];
  const isCI =
    env["CI"] === "true" || env["GITHUB_ACTIONS"] === "true" || env["GITLAB_CI"] === "true";
  const isWindows = process.platform === "win32";

  const width = stdout.columns ?? 80;
  const height = stdout.rows ?? 24;

  const isDumb = term === "dumb" || noColor;

  let colorSupport = ColorSupport.None;
  if (!isDumb && (forceColor || isTTY)) {
    if (env["COLORTERM"] === "truecolor" || env["COLORTERM"] === "24bit") {
      colorSupport = ColorSupport.TrueColor;
    } else if (term?.includes("256color") || termProgram === "vscode" || termProgram === "Hyper") {
      colorSupport = ColorSupport.Ansi256;
    } else if (isTTY) {
      colorSupport = ColorSupport.Basic;
    }
  }

  const unicodeSupport =
    !isWindows ||
    termProgram === "vscode" ||
    termProgram === "Hyper" ||
    env["WT_SESSION"] !== undefined;

  cachedCapabilities = {
    isTTY,
    isStderrTTY,
    width,
    height,
    colorSupport,
    unicodeSupport,
    isDumb,
    isCI,
    noColor,
    forceColor,
    term,
    termProgram,
    isWindows,
  };

  return cachedCapabilities;
}

/**
 * Resets the cached terminal capabilities, forcing re-detection on next call.
 * Useful for testing or when terminal properties may have changed.
 */
export function resetTerminalCapabilities(): void {
  cachedCapabilities = undefined;
}

/**
 * Returns whether the terminal supports interactive prompts.
 * Requires a TTY on both stdin and stdout, and not in a CI environment
 * unless explicitly forced.
 */
export function isInteractive(): boolean {
  const caps = detectTerminalCapabilities();
  if (caps.isCI && !caps.forceColor) return false;
  return caps.isTTY && process.stdin.isTTY === true;
}

/**
 * Returns whether color output should be used.
 */
export function shouldUseColor(): boolean {
  const caps = detectTerminalCapabilities();
  if (caps.noColor) return false;
  if (caps.forceColor) return true;
  return caps.colorSupport > ColorSupport.None && caps.isTTY;
}

/**
 * Returns the effective terminal width, clamped to a minimum.
 */
export function getTerminalWidth(minWidth = 40): number {
  const caps = detectTerminalCapabilities();
  return Math.max(minWidth, caps.width);
}

/**
 * Returns whether Unicode characters should be used.
 */
export function shouldUseUnicode(): boolean {
  const caps = detectTerminalCapabilities();
  return caps.unicodeSupport;
}
