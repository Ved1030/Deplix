import figlet from "figlet";
import { createTheme, getTerminalWidth } from "./theme.js";

const BANNER_TEXT = "DEPLIX.AI";
const TAGLINE = "Detect. Diagnose. Fix. Deploy.";

/** Banner display options. */
export interface BannerOptions {
  /** Version string to display. */
  version: string;
  /** Current workspace path. */
  workspace: string;
  /** Whether to use the compact (narrow terminal) layout. */
  compact?: boolean;
}

/**
 * Renders the Deplix banner.
 * Uses figlet for wide terminals, falls back to plain text for narrow terminals.
 */
export function renderBanner(options: BannerOptions): string {
  const { version, workspace, compact = false } = options;
  const theme = createTheme();
  const width = getTerminalWidth();

  const lines: string[] = [];

  if (!compact && width >= 60) {
    try {
      const figletText = figlet.textSync(BANNER_TEXT, {
        font: "Standard",
        horizontalLayout: "default",
        verticalLayout: "default",
        width: width,
        whitespaceBreak: true,
      });
      lines.push(theme.primary(figletText));
    } catch {
      lines.push(theme.primary(BANNER_TEXT));
    }
  } else {
    lines.push(theme.primary(BANNER_TEXT));
  }

  lines.push(theme.secondary(TAGLINE));
  lines.push("");
  lines.push(theme.muted(`Version: ${version}`));
  lines.push(theme.muted("Local-first | Open Source"));
  lines.push("");
  lines.push(theme.info("Current workspace:"));
  lines.push(theme.accent(workspace));
  lines.push("");

  return lines.join("\n");
}

/**
 * Renders a compact banner for narrow terminals or non-interactive use.
 */
export function renderCompactBanner(version: string): string {
  const theme = createTheme();
  return `${theme.primary(BANNER_TEXT)} ${theme.muted(`v${version}`)}\n${theme.secondary(TAGLINE)}`;
}

/**
 * Renders a minimal banner for JSON output mode or when banner is not needed.
 */
export function renderMinimalBanner(version: string): string {
  const theme = createTheme();
  return `${theme.primary(BANNER_TEXT)} ${theme.muted(`v${version}`)}`;
}
