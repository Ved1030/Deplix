import type { TuiTheme } from "./theme.js";

/**
 * A custom geometric DEPLIX.AI wordmark drawn with terminal block cells.
 *
 * The full mark is five rows high and fifty cells wide. Narrow terminals use a
 * single-line compact mark. Unicode-incapable terminals receive the same
 * geometry drawn with `#` so that no replacement glyphs ever appear.
 */

type Glyph = readonly string[];

const GLYPHS: Readonly<Record<string, Glyph>> = {
  D: ["████ ", "█   █", "█   █", "█   █", "████ "],
  E: ["█████", "█    ", "████ ", "█    ", "█████"],
  P: ["████ ", "█   █", "████ ", "█    ", "█    "],
  L: ["█    ", "█    ", "█    ", "█    ", "█████"],
  I: ["█████", "  █  ", "  █  ", "  █  ", "█████"],
  X: ["█   █", " █ █ ", "  █  ", " █ █ ", "█   █"],
  ".": ["  ", "  ", "  ", "  ", "██"],
  A: [" ███ ", "█   █", "█████", "█   █", "█   █"],
};

const ORDER = ["D", "E", "P", "L", "I", "X", ".", "A", "I"] as const;
const ROW_COUNT = 5;

export const LOGO_WIDTH = 50;
export const COMPACT_LOGO_WIDTH = 9;

/** Whether the full block wordmark fits the given layout. */
export function canUseFullLogo(width: number, availableHeight: number): boolean {
  return width >= LOGO_WIDTH + 6 && availableHeight >= 14;
}

/** Renders the full five-row wordmark with teal DEPLIX and bright AI. */
export function fullLogoRows(theme: TuiTheme): string[] {
  const fill = theme.unicode ? "█" : "#";
  const rows: string[] = [];
  for (let row = 0; row < ROW_COUNT; row++) {
    let line = "";
    ORDER.forEach((character, index) => {
      const glyph = GLYPHS[character]?.[row] ?? "";
      const text = theme.unicode ? glyph : glyph.replace(/█/g, fill);
      const tone = index < 6 ? "brand" : index === 6 ? "muted" : "brandBright";
      line += theme.paint(text, { tone, bold: index !== 6 });
      if (index < ORDER.length - 1) line += " ";
    });
    rows.push(line);
  }
  return rows;
}

/** Renders the single-line compact mark for narrow or short terminals. */
export function compactLogoRows(theme: TuiTheme): string[] {
  return [
    theme.paint("DEPLIX", { tone: "brand", bold: true }) +
      theme.paint(".", { tone: "muted", bold: true }) +
      theme.paint("AI", { tone: "brandBright", bold: true }),
  ];
}

/** Returns the wordmark rows without horizontal centering. */
export function logoRows(theme: TuiTheme, full: boolean): string[] {
  return full ? fullLogoRows(theme) : compactLogoRows(theme);
}
