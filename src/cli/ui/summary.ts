import {
  createTheme,
  getIndicatorChars,
  getTerminalWidth,
  wrapText,
  shouldUseUnicode,
  visibleWidth,
  padRightVisible,
} from "./theme.js";

/** Options for rendering a summary panel. */
export interface SummaryOptions {
  /** Summary title. */
  title: string;
  /** Key-value pairs to display. */
  items: Record<string, string | number | boolean | undefined>;
  /** Whether to use a boxed layout. */
  boxed?: boolean;
  /** Custom formatter for values. */
  formatValue?: (value: string | number | boolean | undefined) => string;
}

/** Renders a summary panel with key-value pairs. */
export function renderSummary(options: SummaryOptions): string {
  const { title, items, boxed = false, formatValue } = options;
  const theme = createTheme();
  const width = getTerminalWidth();

  const lines: string[] = [];

  if (boxed) {
    const boxChars = width >= 60 && shouldUseUnicode() ? getUnicodeBoxChars() : getAsciiBoxChars();
    const contentWidth = width - 4;

    lines.push(
      `${boxChars.topLeft}${boxChars.horizontal.repeat(contentWidth)}${boxChars.topRight}`,
    );
    lines.push(
      `${boxChars.vertical} ${theme.primary(title)}${padRightVisible(" ", contentWidth - visibleWidth(title))} ${boxChars.vertical}`,
    );
    lines.push(
      `${boxChars.teeRight}${boxChars.horizontal.repeat(contentWidth)}${boxChars.teeLeft}`,
    );

    for (const [key, value] of Object.entries(items)) {
      if (value === undefined) continue;
      const formattedValue = formatValue ? formatValue(value) : String(value);
      const keyStr = theme.muted(key);
      const valueStr = theme.accent(formattedValue);
      const line = ` ${keyStr}: ${valueStr}`;
      const wrapped = wrapText(line, contentWidth - 2);
      for (const w of wrapped) {
        lines.push(`${boxChars.vertical} ${padRightVisible(w, contentWidth)} ${boxChars.vertical}`);
      }
    }

    lines.push(
      `${boxChars.bottomLeft}${boxChars.horizontal.repeat(contentWidth)}${boxChars.bottomRight}`,
    );
  } else {
    lines.push(theme.primary(title));
    for (const [key, value] of Object.entries(items)) {
      if (value === undefined) continue;
      const formattedValue = formatValue ? formatValue(value) : String(value);
      lines.push(`${theme.muted(key)}: ${theme.accent(formattedValue)}`);
    }
  }

  return lines.join("\n");
}

function getUnicodeBoxChars() {
  return {
    topLeft: "┌",
    topRight: "┐",
    bottomLeft: "└",
    bottomRight: "┘",
    horizontal: "─",
    vertical: "│",
    teeRight: "├",
    teeLeft: "┤",
  };
}

function getAsciiBoxChars() {
  return {
    topLeft: "+",
    topRight: "+",
    bottomLeft: "+",
    bottomRight: "+",
    horizontal: "-",
    vertical: "|",
    teeRight: "+",
    teeLeft: "+",
  };
}

/** Status indicator types. */
export type StatusType = "pending" | "running" | "success" | "warning" | "error" | "skipped";

/** Options for a status indicator. */
export interface StatusOptions {
  /** Status label. */
  label: string;
  /** Current status. */
  status: StatusType;
  /** Optional detail text. */
  detail?: string;
  /** Whether to show spinner for running status. */
  showSpinner?: boolean;
}

/** Renders a status indicator line. */
export function renderStatus(options: StatusOptions): string {
  const { label, status, detail, showSpinner = false } = options;
  const theme = createTheme();
  const indicators = getIndicatorChars();

  let indicator: string;
  let style: (text: string) => string;

  switch (status) {
    case "pending":
      indicator = indicators.radioOff;
      style = theme.muted;
      break;
    case "running":
      indicator = showSpinner
        ? (indicators.spinnerFrames[0] ?? indicators.arrowRight)
        : indicators.arrowRight;
      style = theme.info;
      break;
    case "success":
      indicator = indicators.check;
      style = theme.success;
      break;
    case "warning":
      indicator = indicators.warning;
      style = theme.warning;
      break;
    case "error":
      indicator = indicators.cross;
      style = theme.error;
      break;
    case "skipped":
      indicator = indicators.radioOff;
      style = theme.muted;
      break;
  }

  const indicatorStyled = style(indicator);
  const labelStyled = theme.accent(label);
  const detailStyled = detail ? theme.muted(` (${detail})`) : "";

  return `${indicatorStyled} ${labelStyled}${detailStyled}`;
}

/** Renders a list of status indicators. */
export function renderStatusList(statuses: StatusOptions[]): string {
  return statuses.map(renderStatus).join("\n");
}

/** Renders a progress bar. */
export function renderProgressBar(
  current: number,
  total: number,
  options: { width?: number; label?: string; showPercentage?: boolean } = {},
): string {
  const { width = 30, label, showPercentage = true } = options;
  const theme = createTheme();
  const boxChars = getUnicodeBoxChars(); // Use box chars for horizontal line

  const percentage = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
  const filled = Math.round((percentage / 100) * width);
  const empty = width - filled;

  const bar =
    theme.success(boxChars.horizontal.repeat(filled)) +
    theme.muted(boxChars.horizontal.repeat(empty));
  const percentageStr = showPercentage ? ` ${percentage}%` : "";

  let result = `[${bar}]${percentageStr}`;
  if (label) {
    result = `${theme.accent(label)} ${result}`;
  }

  return result;
}
