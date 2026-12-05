import chalk from "chalk";
import { shouldUseColor, shouldUseUnicode, getTerminalWidth } from "../utils/terminal.js";

/** Semantic color roles for the CLI. */
export interface ThemeColors {
  primary: (text: string) => string;
  secondary: (text: string) => string;
  success: (text: string) => string;
  warning: (text: string) => string;
  error: (text: string) => string;
  info: (text: string) => string;
  ai: (text: string) => string;
  muted: (text: string) => string;
  accent: (text: string) => string;
}

/** Creates a theme for the current terminal capabilities. */
export function createTheme(): ThemeColors {
  const useColor = shouldUseColor();

  if (!useColor) {
    return {
      primary: (t) => t,
      secondary: (t) => t,
      success: (t) => t,
      warning: (t) => t,
      error: (t) => t,
      info: (t) => t,
      ai: (t) => t,
      muted: (t) => t,
      accent: (t) => t,
    };
  }

  return {
    primary: chalk.cyan,
    secondary: chalk.gray,
    success: chalk.green,
    warning: chalk.yellow,
    error: chalk.red,
    info: chalk.blue,
    ai: chalk.magenta,
    muted: chalk.dim,
    accent: chalk.bold.cyan,
  };
}

export { shouldUseColor, shouldUseUnicode, getTerminalWidth };

/** Box drawing characters with ASCII fallbacks. */
export interface BoxChars {
  topLeft: string;
  topRight: string;
  bottomLeft: string;
  bottomRight: string;
  horizontal: string;
  vertical: string;
  teeUp: string;
  teeDown: string;
  teeLeft: string;
  teeRight: string;
  cross: string;
}

/** Returns box drawing characters appropriate for the terminal. */
export function getBoxChars(): BoxChars {
  if (shouldUseUnicode()) {
    return {
      topLeft: "┌",
      topRight: "┐",
      bottomLeft: "└",
      bottomRight: "┘",
      horizontal: "─",
      vertical: "│",
      teeUp: "┴",
      teeDown: "┬",
      teeLeft: "┤",
      teeRight: "├",
      cross: "┼",
    };
  }
  return {
    topLeft: "+",
    topRight: "+",
    bottomLeft: "+",
    bottomRight: "+",
    horizontal: "-",
    vertical: "|",
    teeUp: "+",
    teeDown: "+",
    teeLeft: "+",
    teeRight: "+",
    cross: "+",
  };
}

/** Indicator characters with ASCII fallbacks. */
export interface IndicatorChars {
  checkboxOn: string;
  checkboxOff: string;
  radioOn: string;
  radioOff: string;
  arrowRight: string;
  arrowDown: string;
  check: string;
  cross: string;
  warning: string;
  info: string;
  spinnerFrames: string[];
}

/** Returns indicator characters appropriate for the terminal. */
export function getIndicatorChars(): IndicatorChars {
  if (shouldUseUnicode()) {
    return {
      checkboxOn: "☑",
      checkboxOff: "☐",
      radioOn: "●",
      radioOff: "○",
      arrowRight: "▶",
      arrowDown: "▼",
      check: "✓",
      cross: "✗",
      warning: "⚠",
      info: "ℹ",
      spinnerFrames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
    };
  }
  return {
    checkboxOn: "[x]",
    checkboxOff: "[ ]",
    radioOn: "(*)",
    radioOff: "( )",
    arrowRight: "->",
    arrowDown: "v",
    check: "OK",
    cross: "XX",
    warning: "!!",
    info: "ii",
    spinnerFrames: ["|", "/", "-", "\\"],
  };
}

/** Spacing and layout constants. */
export const SPACING = {
  indent: "  ",
  doubleIndent: "    ",
  sectionGap: "\n",
  itemGap: "\n",
} as const;

/** Creates a styled section heading. */
export function createHeading(text: string, theme: ThemeColors): string {
  return theme.primary(text);
}

/** Creates a styled key-value pair. */
export function createKeyValue(key: string, value: string, theme: ThemeColors): string {
  return `${theme.muted(key)}: ${value}`;
}

/** Creates a styled bullet point. */
export function createBullet(text: string, theme: ThemeColors, indicator = "•"): string {
  return `${theme.secondary(indicator)} ${text}`;
}

/** Creates a styled numbered item. */
export function createNumberedItem(index: number, text: string, theme: ThemeColors): string {
  return `${theme.secondary(`${index}.`)} ${text}`;
}

/** Truncates text to fit within a width, adding ellipsis if needed. */
export function truncate(text: string, maxWidth: number): string {
  if (text.length <= maxWidth) return text;
  if (maxWidth <= 3) return text.slice(0, maxWidth);
  return text.slice(0, maxWidth - 3) + "...";
}

/** Wraps text to a maximum width. */
export function wrapText(text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (testLine.length <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
      const width = Math.floor(maxWidth);
      if (width > 0) {
        while (currentLine.length > width) {
          lines.push(currentLine.slice(0, width));
          currentLine = currentLine.slice(width);
        }
      }
    }
  }
  if (currentLine) lines.push(currentLine);

  return lines;
}

/** Pads text to a specific width. */
export function padRight(text: string, width: number): string {
  return text.padEnd(width, " ");
}

/** Pads text to a specific width on the left. */
export function padLeft(text: string, width: number): string {
  return text.padStart(width, " ");
}

/** ANSI escape sequence regex for stripping color codes. */
const ANSI_ESCAPE_REGEX = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");

/** Calculates the visible width of a string (excluding ANSI escape sequences). */
export function visibleWidth(text: string): number {
  return text.replace(ANSI_ESCAPE_REGEX, "").length;
}

/** Pads text to a specific visible width (accounting for ANSI escape sequences). */
export function padRightVisible(text: string, width: number): string {
  const visible = visibleWidth(text);
  if (visible >= width) return text;
  return text + " ".repeat(width - visible);
}

/** Truncates text to fit within a visible width, adding ellipsis if needed. */
export function truncateVisible(text: string, maxWidth: number): string {
  const visible = visibleWidth(text);
  if (visible <= maxWidth) return text;
  if (maxWidth <= 3) return text.slice(0, maxWidth);
  // Find the position where visible width reaches maxWidth - 3
  let result = "";
  let visibleCount = 0;
  for (const char of text) {
    result += char;
    if (!ANSI_ESCAPE_REGEX.test(char)) {
      visibleCount++;
      if (visibleCount >= maxWidth - 3) break;
    }
  }
  return result + "...";
}
