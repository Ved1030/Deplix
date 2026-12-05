import { describe, expect, it } from "vitest";
import {
  centerCells,
  centerStyled,
  formatDuration,
  padCells,
  stripAnsi,
  textWidth,
  truncateCells,
  wrapCells,
} from "../../../../src/cli/tui/cells.js";

describe("terminal cells", () => {
  it("strips only SGR styling when measuring visible cells", () => {
    expect(stripAnsi("\x1b[1;38;2;20;184;166mhello\x1b[0m")).toBe("hello");
    expect(textWidth("\x1b[1m界\x1b[0m")).toBe(2);
    expect(textWidth("e\u0301")).toBe(1);
    expect(textWidth("🌱")).toBe(2);
  });

  it("wraps at word boundaries while honoring explicit newlines and wide glyphs", () => {
    expect(wrapCells("one two three", 7)).toEqual(["one two", "three"]);
    expect(wrapCells("first\nsecond", 40)).toEqual(["first", "second"]);
    expect(wrapCells("界界x", 4)).toEqual(["界界", "x"]);
    expect(wrapCells("supercalifragilistic", 8)).toEqual(["supercal", "ifragili", "stic"]);
    expect(wrapCells("a", 1)).toEqual(["a"]);
  });

  it("truncates, pads and centers without exceeding the requested width", () => {
    expect(truncateCells("deployment", 7)).toBe("deploy…");
    expect(truncateCells("deployment", 7, false)).toBe("deploym");
    expect(truncateCells("界界界", 5)).toBe("界界…");
    expect(truncateCells("abc", 0)).toBe("");
    expect(padCells("abc", 6)).toBe("abc   ");
    expect(padCells("abcdef", 3)).toBe("abcdef");
    expect(centerCells("ab", 6)).toBe("  ab");
    expect(centerCells("abcdef", 4)).toBe("abc…");
    expect(centerStyled("\x1b[1mab\x1b[0m", 6)).toBe("  \x1b[1mab\x1b[0m");
  });

  it("formats truthful durations", () => {
    expect(formatDuration(12)).toBe("12 ms");
    expect(formatDuration(1250)).toBe("1.25 s");
    expect(formatDuration(-1)).toBe("unknown");
    expect(formatDuration(Number.NaN)).toBe("unknown");
  });
});
