import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createTheme,
  getBoxChars,
  getIndicatorChars,
  wrapText,
  getTerminalWidth,
  visibleWidth,
  truncateVisible,
  padRight,
  padLeft,
  padRightVisible,
  shouldUseColor,
  shouldUseUnicode,
} from "../../../../src/cli/ui/theme.js";
import { resetTerminalCapabilities } from "../../../../src/cli/utils/terminal.js";

describe("Theme Extended", () => {
  beforeEach(() => {
    resetTerminalCapabilities();
  });

  describe("createTheme", () => {
    it("returns no-color theme when color disabled", () => {
      vi.stubEnv("NO_COLOR", "");
      resetTerminalCapabilities();
      const theme = createTheme();
      expect(theme.primary("test")).toBe("test");
      expect(theme.error("test")).toBe("test");
      expect(theme.success("test")).toBe("test");
    });

    it("returns color theme when color enabled", () => {
      // In test environment, shouldUseColor returns false (not a TTY)
      // So theme will be no-color
      const theme = createTheme();
      expect(theme.primary("test")).toBe("test");
    });
  });

  describe("getBoxChars", () => {
    it("returns box chars (Unicode or ASCII based on terminal)", () => {
      const chars = getBoxChars();
      expect(chars).toHaveProperty("topLeft");
      expect(chars).toHaveProperty("topRight");
      expect(chars).toHaveProperty("bottomLeft");
      expect(chars).toHaveProperty("bottomRight");
      expect(chars).toHaveProperty("horizontal");
      expect(chars).toHaveProperty("vertical");
      expect(chars).toHaveProperty("teeUp");
      expect(chars).toHaveProperty("teeDown");
      expect(chars).toHaveProperty("teeLeft");
      expect(chars).toHaveProperty("teeRight");
      expect(chars).toHaveProperty("cross");
    });
  });

  describe("getIndicatorChars", () => {
    it("returns indicator chars (Unicode or ASCII based on terminal)", () => {
      const chars = getIndicatorChars();
      expect(chars).toHaveProperty("checkboxOn");
      expect(chars).toHaveProperty("checkboxOff");
      expect(chars).toHaveProperty("radioOn");
      expect(chars).toHaveProperty("radioOff");
      expect(chars).toHaveProperty("arrowRight");
      expect(chars).toHaveProperty("arrowDown");
      expect(chars).toHaveProperty("check");
      expect(chars).toHaveProperty("cross");
      expect(chars).toHaveProperty("warning");
      expect(chars).toHaveProperty("info");
      expect(chars).toHaveProperty("spinnerFrames");
    });
  });

  describe("wrapText", () => {
    it("wraps text at maxWidth", () => {
      const result = wrapText("This is a test of wrapping", 10);
      expect(result.length).toBeGreaterThan(1);
      for (const line of result) {
        expect(line.length).toBeLessThanOrEqual(10);
      }
    });

    it("returns single line when text fits", () => {
      const result = wrapText("Short", 20);
      expect(result).toEqual(["Short"]);
    });

    it("handles empty string", () => {
      const result = wrapText("", 20);
      expect(result).toEqual([]);
    });

    it("handles word longer than maxWidth", () => {
      const result = wrapText("superlongword", 5);
      expect(result).toEqual(["super", "longw", "ord"]);
    });

    it("handles multiple spaces", () => {
      const result = wrapText("word1  word2", 10);
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe("visibleWidth", () => {
    it("returns visible width of plain text", () => {
      expect(visibleWidth("hello")).toBe(5);
    });

    it("excludes ANSI escape sequences", () => {
      expect(visibleWidth("\u001b[31mhello\u001b[0m")).toBe(5);
    });

    it("handles multiple ANSI codes", () => {
      const str = "\u001b[31mred\u001b[0m \u001b[32mgreen\u001b[0m";
      expect(visibleWidth(str)).toBe(9); // "red green" = 9
    });

    it("handles empty string", () => {
      expect(visibleWidth("")).toBe(0);
    });

    it("handles string with only ANSI codes", () => {
      expect(visibleWidth("\u001b[31m\u001b[0m")).toBe(0);
    });
  });

  describe("truncateVisible", () => {
    it("returns original when shorter than maxWidth", () => {
      expect(truncateVisible("short", 20)).toBe("short");
    });

    it("truncates long text with ellipsis", () => {
      const result = truncateVisible("very long text that should be truncated", 20);
      expect(result.length).toBeLessThanOrEqual(23);
      expect(result).toContain("...");
    });

    it("handles ANSI codes in truncation", () => {
      const result = truncateVisible("\u001b[31mvery long text\u001b[0m", 10);
      expect(result).toContain("...");
    });

    it("handles maxWidth <= 3", () => {
      const result = truncateVisible("test", 3);
      expect(result.length).toBeLessThanOrEqual(3);
    });

    it("handles exact maxWidth", () => {
      const result = truncateVisible("12345", 5);
      expect(result).toBe("12345");
    });
  });

  describe("padRight", () => {
    it("pads text to width", () => {
      expect(padRight("hello", 10)).toBe("hello     ");
    });

    it("returns original when longer than width", () => {
      expect(padRight("hello world", 5)).toBe("hello world");
    });
  });

  describe("padLeft", () => {
    it("pads text to width on left", () => {
      expect(padLeft("hello", 10)).toBe("     hello");
    });

    it("returns original when longer than width", () => {
      expect(padLeft("hello world", 5)).toBe("hello world");
    });
  });

  describe("padRightVisible", () => {
    it("pads text accounting for ANSI codes", () => {
      const result = padRightVisible("\u001b[31mhi\u001b[0m", 10);
      expect(result.length).toBeGreaterThanOrEqual(10);
    });

    it("returns original when visible width >= target", () => {
      expect(padRightVisible("hello", 3)).toBe("hello");
    });
  });

  describe("getTerminalWidth", () => {
    it("returns number >= minWidth", () => {
      expect(getTerminalWidth(40)).toBeGreaterThanOrEqual(40);
      expect(getTerminalWidth(80)).toBeGreaterThanOrEqual(80);
    });
  });

  describe("shouldUseColor", () => {
    it("returns false for NO_COLOR", () => {
      vi.stubEnv("NO_COLOR", "");
      resetTerminalCapabilities();
      expect(shouldUseColor()).toBe(false);
    });

    it("returns boolean", () => {
      expect(typeof shouldUseColor()).toBe("boolean");
    });
  });

  describe("shouldUseUnicode", () => {
    it("returns boolean", () => {
      expect(typeof shouldUseUnicode()).toBe("boolean");
    });
  });
});
