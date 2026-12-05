import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("chalk", () => ({
  default: {
    cyan: (t: string) => t,
    gray: (t: string) => t,
    green: (t: string) => t,
    yellow: (t: string) => t,
    red: (t: string) => t,
    blue: (t: string) => t,
    magenta: (t: string) => t,
    dim: (t: string) => t,
    bold: { cyan: (t: string) => t },
  },
}));

vi.mock("../../../../src/cli/utils/terminal.js", () => ({
  shouldUseColor: vi.fn(),
  shouldUseUnicode: vi.fn(),
  getTerminalWidth: vi.fn().mockReturnValue(80),
}));

const { shouldUseColor, shouldUseUnicode } = await import("../../../../src/cli/utils/terminal.js");

const mockShouldUseColor = vi.mocked(shouldUseColor);
const mockShouldUseUnicode = vi.mocked(shouldUseUnicode);

const {
  createTheme,
  getBoxChars,
  getIndicatorChars,
  SPACING,
  createHeading,
  createKeyValue,
  createBullet,
  createNumberedItem,
  truncate,
  wrapText,
  padRight,
  padLeft,
  visibleWidth,
  padRightVisible,
  truncateVisible,
} = await import("../../../../src/cli/ui/theme.js");

describe("Theme Utils", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShouldUseColor.mockReturnValue(true);
    mockShouldUseUnicode.mockReturnValue(true);
  });

  describe("createTheme", () => {
    it("returns color functions when color is enabled", () => {
      mockShouldUseColor.mockReturnValue(true);

      const theme = createTheme();

      expect(typeof theme.primary).toBe("function");
      expect(typeof theme.success).toBe("function");
      expect(typeof theme.error).toBe("function");
    });

    it("returns identity functions when color is disabled", () => {
      mockShouldUseColor.mockReturnValue(false);

      const theme = createTheme();

      expect(theme.primary("test")).toBe("test");
      expect(theme.success("test")).toBe("test");
      expect(theme.error("test")).toBe("test");
      expect(theme.warning("test")).toBe("test");
      expect(theme.info("test")).toBe("test");
      expect(theme.ai("test")).toBe("test");
      expect(theme.muted("test")).toBe("test");
      expect(theme.accent("test")).toBe("test");
    });
  });

  describe("getBoxChars", () => {
    it("returns Unicode box chars when Unicode is enabled", () => {
      mockShouldUseUnicode.mockReturnValue(true);

      const chars = getBoxChars();

      expect(chars.topLeft).toBe("┌");
      expect(chars.horizontal).toBe("─");
      expect(chars.vertical).toBe("│");
    });

    it("returns ASCII box chars when Unicode is disabled", () => {
      mockShouldUseUnicode.mockReturnValue(false);

      const chars = getBoxChars();

      expect(chars.topLeft).toBe("+");
      expect(chars.horizontal).toBe("-");
      expect(chars.vertical).toBe("|");
    });
  });

  describe("getIndicatorChars", () => {
    it("returns Unicode indicator chars when Unicode is enabled", () => {
      mockShouldUseUnicode.mockReturnValue(true);

      const chars = getIndicatorChars();

      expect(chars.checkboxOn).toBe("☑");
      expect(chars.check).toBe("✓");
      expect(chars.spinnerFrames).toHaveLength(10);
    });

    it("returns ASCII indicator chars when Unicode is disabled", () => {
      mockShouldUseUnicode.mockReturnValue(false);

      const chars = getIndicatorChars();

      expect(chars.checkboxOn).toBe("[x]");
      expect(chars.check).toBe("OK");
      expect(chars.spinnerFrames).toEqual(["|", "/", "-", "\\"]);
    });
  });

  describe("SPACING", () => {
    it("has correct spacing constants", () => {
      expect(SPACING.indent).toBe("  ");
      expect(SPACING.doubleIndent).toBe("    ");
      expect(SPACING.sectionGap).toBe("\n");
      expect(SPACING.itemGap).toBe("\n");
    });
  });

  describe("createHeading", () => {
    it("applies primary theme color", () => {
      const theme = createTheme();
      const result = createHeading("Test Heading", theme);

      expect(result).toBe("Test Heading");
    });
  });

  describe("createKeyValue", () => {
    it("formats key-value pair with muted key", () => {
      const theme = createTheme();
      const result = createKeyValue("key", "value", theme);

      expect(result).toContain("key");
      expect(result).toContain("value");
    });
  });

  describe("createBullet", () => {
    it("creates bullet with default indicator", () => {
      const theme = createTheme();
      const result = createBullet("item", theme);

      expect(result).toContain("item");
      expect(result).toContain("•");
    });

    it("creates bullet with custom indicator", () => {
      const theme = createTheme();
      const result = createBullet("item", theme, "->");

      expect(result).toContain("item");
      expect(result).toContain("->");
    });
  });

  describe("createNumberedItem", () => {
    it("creates numbered item", () => {
      const theme = createTheme();
      const result = createNumberedItem(1, "item", theme);

      expect(result).toContain("1.");
      expect(result).toContain("item");
    });
  });

  describe("truncate", () => {
    it("returns text unchanged when shorter than maxWidth", () => {
      expect(truncate("hello", 10)).toBe("hello");
    });

    it("truncates text when longer than maxWidth", () => {
      expect(truncate("hello world", 8)).toBe("hello...");
    });

    it("handles maxWidth <= 3", () => {
      expect(truncate("hello", 3)).toBe("hel");
      expect(truncate("hello", 2)).toBe("he");
      expect(truncate("hello", 1)).toBe("h");
    });

    it("handles exact maxWidth", () => {
      expect(truncate("hello", 5)).toBe("hello");
    });
  });

  describe("wrapText", () => {
    it("wraps text to maxWidth", () => {
      const result = wrapText("hello world this is a test", 10);

      expect(result.length).toBeGreaterThan(1);
      expect(result.every((line) => line.length <= 10)).toBe(true);
    });

    it("handles single word longer than maxWidth", () => {
      const result = wrapText("supercalifragilisticexpialidocious", 10);

      expect(result).toEqual(["supercalif", "ragilistic", "expialidoc", "ious"]);
    });

    it("handles empty string", () => {
      const result = wrapText("", 10);

      expect(result).toEqual([]);
    });

    it("handles text without spaces", () => {
      const result = wrapText("nospaceshere", 5);

      expect(result).toEqual(["nospa", "ceshe", "re"]);
    });
  });

  describe("padRight", () => {
    it("pads text to width", () => {
      expect(padRight("hi", 5)).toBe("hi   ");
    });

    it("returns text unchanged when longer than width", () => {
      expect(padRight("hello world", 5)).toBe("hello world");
    });

    it("handles exact width", () => {
      expect(padRight("hello", 5)).toBe("hello");
    });
  });

  describe("padLeft", () => {
    it("pads text to width on left", () => {
      expect(padLeft("hi", 5)).toBe("   hi");
    });

    it("returns text unchanged when longer than width", () => {
      expect(padLeft("hello world", 5)).toBe("hello world");
    });

    it("handles exact width", () => {
      expect(padLeft("hello", 5)).toBe("hello");
    });
  });

  describe("visibleWidth", () => {
    it("calculates visible width of plain text", () => {
      expect(visibleWidth("hello")).toBe(5);
    });

    it("excludes ANSI escape sequences", () => {
      const colored = "\x1b[31mhello\x1b[0m";
      expect(visibleWidth(colored)).toBe(5);
    });

    it("handles multiple escape sequences", () => {
      const colored = "\x1b[1m\x1b[31mhello\x1b[0m";
      expect(visibleWidth(colored)).toBe(5);
    });
  });

  describe("padRightVisible", () => {
    it("pads text to visible width", () => {
      const result = padRightVisible("hi", 5);
      expect(result).toBe("hi   ");
    });

    it("handles ANSI escape sequences", () => {
      const colored = "\x1b[31mhi\x1b[0m";
      const result = padRightVisible(colored, 5);
      expect(visibleWidth(result)).toBe(5);
    });

    it("returns text unchanged when visible width >= width", () => {
      expect(padRightVisible("hello", 3)).toBe("hello");
    });
  });

  describe("truncateVisible", () => {
    it("returns text unchanged when visible width <= maxWidth", () => {
      expect(truncateVisible("hi", 5)).toBe("hi");
    });

    it("truncates text when visible width > maxWidth", () => {
      const result = truncateVisible("hello world", 8);
      expect(visibleWidth(result)).toBeLessThanOrEqual(8);
      expect(result.endsWith("...")).toBe(true);
    });

    it("handles maxWidth <= 3", () => {
      expect(truncateVisible("hello", 3)).toBe("hel");
      expect(truncateVisible("hello", 2)).toBe("he");
    });

    it("handles ANSI escape sequences", () => {
      const colored = "\x1b[31mhello world\x1b[0m";
      const result = truncateVisible(colored, 8);
      expect(visibleWidth(result)).toBeLessThanOrEqual(8);
      expect(result.endsWith("...")).toBe(true);
    });

    it("stops at maxWidth - 3 visible characters", () => {
      const result = truncateVisible("hello world", 8);
      const visible = visibleWidth(result);
      expect(visible).toBeLessThanOrEqual(8);
    });
  });
});
