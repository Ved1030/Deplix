import { describe, expect, it } from "vitest";
import { textWidth } from "../../../../src/cli/tui/cells.js";
import {
  COMPACT_LOGO_WIDTH,
  LOGO_WIDTH,
  canUseFullLogo,
  compactLogoRows,
  fullLogoRows,
  logoRows,
} from "../../../../src/cli/tui/logo.js";
import { createTuiTheme } from "../../../../src/cli/tui/theme.js";

const theme = createTuiTheme({ color: false, unicode: true });

describe("DEPLIX.AI wordmark", () => {
  it("uses the full block mark only when it fits", () => {
    expect(canUseFullLogo(LOGO_WIDTH + 6, 14)).toBe(true);
    expect(canUseFullLogo(LOGO_WIDTH + 5, 20)).toBe(false);
    expect(canUseFullLogo(LOGO_WIDTH + 6, 13)).toBe(false);
  });

  it("renders five fixed-width rows with the brand split", () => {
    const rows = fullLogoRows(theme);
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(textWidth(row)).toBe(LOGO_WIDTH);
    expect(rows.join("\n")).toContain("█");
    expect(rows.join("")).not.toContain("\x1b");
  });

  it("renders the same geometry with a hash fallback for ASCII terminals", () => {
    const ascii = createTuiTheme({ color: false, unicode: false });
    const rows = fullLogoRows(ascii);
    expect(rows).toHaveLength(5);
    expect(rows.join("\n")).toContain("#");
    expect(rows.join("\n")).not.toContain("█");
    for (const row of rows) expect(textWidth(row)).toBe(LOGO_WIDTH);
  });

  it("falls back to a compact one-line wordmark", () => {
    const rows = compactLogoRows(theme);
    expect(rows).toEqual(["DEPLIX.AI"]);
    expect(textWidth(rows[0] ?? "")).toBe(COMPACT_LOGO_WIDTH);
    expect(logoRows(theme, false)).toEqual(rows);
    expect(logoRows(theme, true)).toHaveLength(5);
  });
});
