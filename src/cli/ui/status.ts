import { createTheme, wrapText, getTerminalWidth } from "./theme.js";

/** Status item for a status display. */
export interface StatusItem {
  /** Item label. */
  label: string;
  /** Item value. */
  value: string | number | boolean | undefined;
  /** Item status type. */
  type?: "info" | "success" | "warning" | "error" | "neutral";
  /** Whether this item is a section header. */
  isHeader?: boolean;
}

/** Options for status display. */
export interface StatusDisplayOptions {
  /** Status items to display. */
  items: StatusItem[];
  /** Title for the status display. */
  title?: string;
  /** Whether to use compact layout. */
  compact?: boolean;
}

/** Renders a status display with multiple items. */
export function renderStatusDisplay(options: StatusDisplayOptions): string {
  const { items, title, compact = false } = options;
  const theme = createTheme();
  const width = getTerminalWidth();

  const lines: string[] = [];

  if (title) {
    lines.push(theme.primary(title));
    lines.push("");
  }

  for (const item of items) {
    if (item.isHeader) {
      if (!compact) lines.push("");
      lines.push(theme.accent(item.label));
      continue;
    }

    if (item.value === undefined) continue;

    const label = theme.muted(item.label);
    const valueStr = String(item.value);
    let valueStyled: string;

    switch (item.type) {
      case "success":
        valueStyled = theme.success(valueStr);
        break;
      case "warning":
        valueStyled = theme.warning(valueStr);
        break;
      case "error":
        valueStyled = theme.error(valueStr);
        break;
      case "info":
        valueStyled = theme.info(valueStr);
        break;
      case "neutral":
      default:
        valueStyled = theme.accent(valueStr);
        break;
    }

    const line = `${label}: ${valueStyled}`;

    if (compact) {
      lines.push(line);
    } else {
      const wrapped = wrapText(line, width - 2);
      lines.push(...wrapped);
    }
  }

  return lines.join("\n");
}

/** Creates a status item with the given properties. */
export function createStatusItem(
  label: string,
  value: string | number | boolean | undefined,
  type: StatusItem["type"] = "neutral",
): StatusItem {
  return { label, value, type };
}

/** Creates a section header status item. */
export function createStatusHeader(label: string): StatusItem {
  return { label, value: "", isHeader: true };
}

/** Formats a boolean value as Yes/No with appropriate coloring. */
export function formatBoolean(value: boolean, yesText = "Yes", noText = "No"): string {
  return value ? yesText : noText;
}

/** Formats a feature availability status. */
export function formatFeatureStatus(available: boolean, plannedPhase?: string): string {
  const theme = createTheme();
  if (available) {
    return theme.success("Available");
  }
  const base = theme.muted("Not implemented");
  if (plannedPhase) {
    return `${base} ${theme.muted(`(planned for ${plannedPhase})`)}`;
  }
  return base;
}
