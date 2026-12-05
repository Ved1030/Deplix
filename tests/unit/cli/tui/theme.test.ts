import { describe, expect, it } from "vitest";
import {
  createTuiTheme,
  detectBackgroundScheme,
  type TuiThemeOptions,
} from "../../../../src/cli/tui/theme.js";

function theme(options: Partial<TuiThemeOptions> = {}) {
  return createTuiTheme({ color: true, unicode: true, ...options });
}

describe("TUI theme", () => {
  it("detects light and dark backgrounds from COLORFGBG only", () => {
    expect(detectBackgroundScheme({})).toBe("dark");
    expect(detectBackgroundScheme({ COLORFGBG: "15;0" })).toBe("dark");
    expect(detectBackgroundScheme({ COLORFGBG: "0;15" })).toBe("light");
    expect(detectBackgroundScheme({ COLORFGBG: "0;7" })).toBe("light");
    expect(detectBackgroundScheme({ COLORFGBG: "invalid" })).toBe("dark");
  });

  it("emits true color foregrounds and surfaces for the detected scheme", () => {
    const dark = theme({ background: "dark" });
    expect(dark.paint("x", { tone: "brand" })).toContain("38;2;20;184;166");
    expect(dark.paint("x", { surface: "base", tone: "text" })).toContain(
      "38;2;229;229;229;48;2;0;0;0",
    );
    expect(dark.paint("x", { surface: "raised" })).toContain("48;2;28;28;28");
    expect(dark.paint("x", { tone: "muted" })).toContain("38;2;163;163;163");

    const light = theme({ background: "light" });
    expect(light.paint("x", { tone: "muted" })).toContain("38;2;71;85;105");
    expect(light.paint("x", { surface: "raised" })).toContain("48;2;227;233;236");
    expect(light.paint("x", { surface: "selected" })).not.toBe(
      dark.paint("x", { surface: "selected" }),
    );
  });

  it("degrades to 256 colors, basic colors and plain text", () => {
    const c256 = theme({ colorSupport: 2 });
    expect(c256.paint("x", { tone: "brand" })).toContain("38;5;37");
    expect(c256.paint("x", { surface: "base" })).toContain("48;5;16");

    const basic = theme({ colorSupport: 1 });
    expect(basic.paint("x", { tone: "brand", surface: "raised", bold: true })).toBe(
      "\x1b[1;36mx\x1b[0m",
    );

    const plain = theme({ color: false, colorSupport: 3 });
    expect(plain.paint("x", { tone: "brand", surface: "raised", bold: true })).toBe("x");
    expect(plain.tone("brand")).toBe("");
    expect(plain.surface("base")).toBe("");
  });

  it("keeps text unstyled and returns no codes without a tone", () => {
    const value = theme();
    expect(value.paint("plain")).toBe("plain");
    expect(value.paint("plain", {})).toBe("plain");
    expect(value.paint("", { tone: "brand" })).toBe("");
    expect(value.colorSupport).toBe(3);
    expect(value.background).toBe("dark");
  });
});
