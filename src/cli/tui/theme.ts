/**
 * Centralized visual theme for the interactive Deplix terminal UI.
 *
 * All terminal styling for the composed interface lives here so that color
 * depth, NO_COLOR, light/dark terminals and ASCII fallbacks are handled in one
 * place. Rendered text is sanitized before it reaches this module.
 */

export type Tone =
  | "brand"
  | "brandBright"
  | "accent"
  | "ai"
  | "success"
  | "warning"
  | "error"
  | "text"
  | "muted"
  | "subtle";

export type Surface = "base" | "raised" | "selected" | "selectedAi" | "user" | "danger" | "warning";

export type BackgroundScheme = "light" | "dark";

export interface TuiThemeOptions {
  /** Whether color may be emitted at all. */
  color: boolean;
  /** Whether Unicode glyphs may be emitted. */
  unicode: boolean;
  /** Node color support level: 0 none, 1 basic, 2 ANSI-256, 3 true color. */
  colorSupport?: number;
  /** Terminal background scheme. Detected from the environment when omitted. */
  background?: BackgroundScheme;
}

export interface PaintStyle {
  tone?: Tone;
  surface?: Surface;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  reverse?: boolean;
}

export interface TuiTheme {
  readonly color: boolean;
  readonly unicode: boolean;
  readonly colorSupport: number;
  readonly background: BackgroundScheme;
  /** Returns a foreground SGR fragment without the escape wrapper. */
  tone(name: Tone): string;
  /** Returns a background SGR fragment without the escape wrapper. */
  surface(name: Surface): string;
  /** Applies a complete style, always closing with a reset when styled. */
  paint(text: string, style?: PaintStyle): string;
}

interface ToneSpec {
  readonly rgb: readonly [number, number, number];
  readonly basic: number;
  readonly c256: number;
}

const TONES: Readonly<Record<Tone, ToneSpec>> = {
  text: { rgb: [229, 229, 229], basic: 39, c256: 254 },
  brand: { rgb: [20, 184, 166], basic: 36, c256: 37 },
  brandBright: { rgb: [45, 212, 191], basic: 96, c256: 45 },
  accent: { rgb: [34, 211, 238], basic: 36, c256: 51 },
  ai: { rgb: [167, 139, 250], basic: 35, c256: 141 },
  success: { rgb: [34, 197, 94], basic: 32, c256: 41 },
  warning: { rgb: [234, 179, 8], basic: 33, c256: 178 },
  error: { rgb: [239, 68, 68], basic: 31, c256: 203 },
  muted: { rgb: [163, 163, 163], basic: 90, c256: 248 },
  subtle: { rgb: [115, 115, 115], basic: 90, c256: 243 },
};

const MUTED_LIGHT: readonly [number, number, number] = [71, 85, 105];
const SUBTLE_LIGHT: readonly [number, number, number] = [100, 116, 139];

interface SurfaceSpec {
  readonly dark: readonly [number, number, number];
  readonly light: readonly [number, number, number];
  readonly dark256: number;
  readonly light256: number;
}

const SURFACES: Readonly<Record<Surface, SurfaceSpec>> = {
  base: { dark: [0, 0, 0], light: [255, 255, 255], dark256: 16, light256: 231 },
  raised: { dark: [28, 28, 28], light: [227, 233, 236], dark256: 234, light256: 254 },
  selected: { dark: [38, 38, 38], light: [232, 232, 232], dark256: 235, light256: 255 },
  selectedAi: { dark: [38, 38, 38], light: [232, 232, 232], dark256: 235, light256: 255 },
  user: { dark: [22, 22, 22], light: [241, 241, 241], dark256: 233, light256: 255 },
  danger: { dark: [59, 31, 36], light: [254, 226, 226], dark256: 52, light256: 224 },
  warning: { dark: [57, 45, 20], light: [254, 243, 199], dark256: 58, light256: 229 },
};

/** Detects the terminal background scheme without executing commands. */
export function detectBackgroundScheme(
  env: Readonly<Record<string, string | undefined>> = process.env,
): BackgroundScheme {
  const value = env["COLORFGBG"];
  if (value) {
    const parts = value.split(";");
    const background = Number(parts[parts.length - 1]);
    if (Number.isFinite(background)) return background >= 7 ? "light" : "dark";
  }
  return "dark";
}

function closest(value: number): number {
  return Math.max(0, Math.min(3, Math.round(value)));
}

function trueColor(rgb: readonly [number, number, number]): string {
  return `38;2;${rgb[0]};${rgb[1]};${rgb[2]}`;
}

function trueBackground(rgb: readonly [number, number, number]): string {
  return `48;2;${rgb[0]};${rgb[1]};${rgb[2]}`;
}

/** Creates the centralized TUI theme for the detected capabilities. */
export function createTuiTheme(options: TuiThemeOptions): TuiTheme {
  const background = options.background ?? detectBackgroundScheme();
  const colorSupport = options.color ? closest(options.colorSupport ?? 3) : 0;
  const color = options.color && colorSupport > 0;
  const unicode = options.unicode;

  const tone = (name: Tone): string => {
    if (!color || (name === "text" && (colorSupport === 1 || background === "light"))) return "";
    const spec = TONES[name];
    if (colorSupport === 1) return String(spec.basic);
    if (colorSupport === 2) return `38;5;${spec.c256}`;
    if (name === "muted") return trueColor(background === "light" ? MUTED_LIGHT : spec.rgb);
    if (name === "subtle") return trueColor(background === "light" ? SUBTLE_LIGHT : spec.rgb);
    return trueColor(spec.rgb);
  };

  const surface = (name: Surface): string => {
    // Limited-color terminals keep their own background. Selection remains
    // visible through the accent marker and bold label instead of a forced fill.
    if (!color || colorSupport === 1) return "";
    const spec = SURFACES[name];
    if (colorSupport === 2) return `48;5;${background === "light" ? spec.light256 : spec.dark256}`;
    return trueBackground(background === "light" ? spec.light : spec.dark);
  };

  const paint = (text: string, style: PaintStyle = {}): string => {
    if (!color || !text) return text;
    const codes: string[] = [];
    if (style.bold) codes.push("1");
    if (style.dim) codes.push("2");
    if (style.italic) codes.push("3");
    if (style.reverse) codes.push("7");
    if (style.tone) {
      const foreground = tone(style.tone);
      if (foreground) codes.push(foreground);
    }
    if (style.surface) {
      const fill = surface(style.surface);
      if (fill) codes.push(fill);
    }
    if (!codes.length) return text;
    return `\x1b[${codes.join(";")}m${text}\x1b[0m`;
  };

  return { color, unicode, colorSupport, background, tone, surface, paint };
}
