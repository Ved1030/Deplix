import { graphemes } from "./input.js";

// Matches SGR sequences produced by the TUI theme. Styled text never contains
// other control sequences because project content is sanitized before styling.
const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;]*m`, "g");

// Match the conventional terminal width for East Asian wide characters and emoji.
const wide =
  /[\u1100-\u115f\u2329-\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}|\ufe0f/u;
const invisible = /^[\p{Mark}\p{Cf}]+$/u;

/** Removes SGR escape sequences from styled text. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

/** Visible terminal cells occupied by one grapheme. */
export function segmentWidth(segment: string): number {
  return invisible.test(segment) ? 0 : wide.test(segment) ? 2 : 1;
}

/** Visible terminal cells occupied by text, ignoring SGR styling. */
export function textWidth(text: string): number {
  let width = 0;
  for (const { segment } of graphemes.segment(stripAnsi(text))) width += segmentWidth(segment);
  return width;
}

/** Hard-wrap editable text, calculating the caret against the same rows. */
export function layoutDraft(text: string, cursor: number, width: number) {
  const rows = [""];
  let column = 0;
  let caretRow = 0;
  let caretColumn = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    const size = segmentWidth(segment);
    if (segment !== "\n" && column + size > width && column > 0) {
      rows.push("");
      column = 0;
    }
    if (index <= cursor) {
      caretRow = rows.length - 1;
      caretColumn = column;
    }
    if (segment === "\n") {
      rows.push("");
      column = 0;
    } else {
      rows[rows.length - 1] += segment;
      column += size;
    }
  }
  if (cursor === text.length) {
    if (column >= width) {
      rows.push("");
      column = 0;
    }
    caretRow = rows.length - 1;
    caretColumn = column;
  }
  return { rows, caretRow, caretColumn };
}

/** Wraps plain text to a terminal-cell width, preserving explicit line breaks. */
export function wrapCells(text: string, width: number): string[] {
  const limit = Math.max(1, width);
  const lines: string[] = [];
  let current: string[] = [];
  let length = 0;
  let lastSpace = -1;

  const commit = () => {
    lines.push(current.join(""));
    current = [];
    length = 0;
    lastSpace = -1;
  };

  for (const { segment } of graphemes.segment(text)) {
    if (segment === "\n") {
      commit();
      continue;
    }
    const size = segmentWidth(segment);
    if (length + size > limit && current.length) {
      if (segment === " ") {
        commit();
        continue;
      }
      if (lastSpace > 0 && lastSpace < current.length) {
        const carry = current.slice(lastSpace).join("").replace(/^\s+/, "");
        lines.push(current.slice(0, lastSpace).join("").replace(/\s+$/, ""));
        current = [...graphemes.segment(carry)].map((entry) => entry.segment);
        length = textWidth(carry);
        lastSpace = -1;
      } else {
        commit();
      }
    }
    if (length + size > limit && current.length) commit();
    if (size > limit) continue;
    current.push(segment);
    length += size;
    if (segment === " ") lastSpace = current.length;
  }
  commit();
  return lines;
}

/**
 * Truncates text to a terminal-cell width. An ellipsis is appended when text is
 * removed and there is room for it.
 */
export function truncateCells(text: string, width: number, ellipsis = true): string {
  const limit = Math.max(0, width);
  if (textWidth(text) <= limit) return text;
  const marker = ellipsis && limit >= 2 ? "…" : "";
  const room = Math.max(0, limit - textWidth(marker));
  let result = "";
  let used = 0;
  for (const { segment } of graphemes.segment(stripAnsi(text))) {
    const size = segmentWidth(segment);
    if (used + size > room) break;
    result += segment;
    used += size;
  }
  return result + marker;
}

/** Pads text on the right to a terminal-cell width. */
export function padCells(text: string, width: number): string {
  const used = textWidth(text);
  return used >= width ? text : text + " ".repeat(width - used);
}

/** Centers text within a terminal-cell width using spaces. */
export function centerCells(text: string, width: number): string {
  const used = textWidth(text);
  if (used >= width) return truncateCells(text, width);
  const left = Math.floor((width - used) / 2);
  return " ".repeat(left) + text;
}

/** Centers styled text within a terminal-cell width using spaces. */
export function centerStyled(text: string, width: number): string {
  const used = textWidth(text);
  if (used >= width) return text;
  return " ".repeat(Math.floor((width - used) / 2)) + text;
}

/** Formats a duration using compact, truthful units. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "unknown";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
