import { createTheme, getIndicatorChars, wrapText, getTerminalWidth } from "./theme.js";

/** Message severity levels. */
export type MessageSeverity = "info" | "success" | "warning" | "error" | "debug";

/** Options for formatting a message. */
export interface MessageOptions {
  /** Prefix indicator character. */
  prefix?: string;
  /** Whether to wrap text to terminal width. */
  wrap?: boolean;
  /** Indentation level. */
  indent?: number;
  /** Additional lines to append. */
  details?: string[];
}

/** Formats a message with the appropriate styling for its severity. */
export function formatMessage(
  text: string,
  severity: MessageSeverity,
  options: MessageOptions = {},
): string {
  const theme = createTheme();
  const indicators = getIndicatorChars();
  const { prefix, wrap = true, indent = 0, details = [] } = options;

  let indicator = prefix;
  if (!indicator) {
    switch (severity) {
      case "success":
        indicator = indicators.check;
        break;
      case "error":
        indicator = indicators.cross;
        break;
      case "warning":
        indicator = indicators.warning;
        break;
      case "info":
        indicator = indicators.info;
        break;
      case "debug":
        indicator = "›";
        break;
    }
  }

  const indentStr = "  ".repeat(indent);
  const styledIndicator = getSeverityStyle(theme, severity)(indicator);
  const styledText = getSeverityStyle(theme, severity)(text);

  const width = getTerminalWidth();
  const availableWidth = width - indentStr.length - indicator.length - 2;

  let mainLine = `${indentStr}${styledIndicator} ${styledText}`;

  if (wrap && mainLine.length > width) {
    const wrapped = wrapText(text, availableWidth);
    mainLine = wrapped
      .map((line, i) => {
        const prefix =
          i === 0
            ? `${indentStr}${styledIndicator} `
            : `${indentStr}${" ".repeat(indicator.length + 2)}`;
        return getSeverityStyle(theme, severity)(prefix + line);
      })
      .join("\n");
  } else {
    mainLine = `${indentStr}${styledIndicator} ${styledText}`;
  }

  const detailLines = details.map((detail) => {
    const wrapped = wrap ? wrapText(detail, availableWidth) : [detail];
    return wrapped
      .map((line) => `${indentStr}${" ".repeat(indicator.length + 2)}${theme.muted(line)}`)
      .join("\n");
  });

  return [mainLine, ...detailLines].join("\n");
}

function getSeverityStyle(theme: ReturnType<typeof createTheme>, severity: MessageSeverity) {
  switch (severity) {
    case "success":
      return theme.success;
    case "error":
      return theme.error;
    case "warning":
      return theme.warning;
    case "info":
      return theme.info;
    case "debug":
      return theme.muted;
  }
}

/** Convenience function for info messages. */
export function info(text: string, options?: MessageOptions): string {
  return formatMessage(text, "info", options);
}

/** Convenience function for success messages. */
export function success(text: string, options?: MessageOptions): string {
  return formatMessage(text, "success", options);
}

/** Convenience function for warning messages. */
export function warning(text: string, options?: MessageOptions): string {
  return formatMessage(text, "warning", options);
}

/** Convenience function for error messages. */
export function error(text: string, options?: MessageOptions): string {
  return formatMessage(text, "error", options);
}

/** Convenience function for debug messages. */
export function debug(text: string, options?: MessageOptions): string {
  return formatMessage(text, "debug", options);
}

/** Formats a section heading. */
export function heading(text: string): string {
  const theme = createTheme();
  return theme.primary(text);
}

/** Formats a sub-heading. */
export function subHeading(text: string): string {
  const theme = createTheme();
  return theme.accent(text);
}

/** Formats a muted/dimmed text. */
export function muted(text: string): string {
  const theme = createTheme();
  return theme.muted(text);
}

/** Formats a key-value pair. */
export function keyValue(key: string, value: string): string {
  const theme = createTheme();
  return `${theme.muted(key)}: ${value}`;
}

/** Formats a bullet list. */
export function bulletList(items: string[], severity: MessageSeverity = "info"): string {
  const indicators = getIndicatorChars();
  return items
    .map((item) => formatMessage(item, severity, { prefix: indicators.arrowRight }))
    .join("\n");
}

/** Formats a numbered list. */
export function numberedList(items: string[], severity: MessageSeverity = "info"): string {
  return items.map((item, i) => formatMessage(`${i + 1}. ${item}`, severity)).join("\n");
}

/** Formats a feature status line (e.g., "Detection & Basic Fix  [FREE]"). */
export function featureStatus(name: string, status: string, available = true): string {
  const theme = createTheme();
  const statusStyled = available ? theme.success(`[${status}]`) : theme.muted(`[${status}]`);
  const nameStyled = available ? theme.accent(name) : theme.muted(name);
  return `${nameStyled}  ${statusStyled}`;
}

/** Formats an empty state message. */
export function emptyState(text: string, suggestion?: string): string {
  const indicators = getIndicatorChars();
  let result = formatMessage(text, "info", { prefix: indicators.info });
  if (suggestion) {
    result +=
      "\n" + formatMessage(suggestion, "info", { prefix: indicators.arrowRight, indent: 1 });
  }
  return result;
}

/** Formats a "not implemented" message. */
export function notImplemented(feature: string, plannedPhase?: string): string {
  const indicators = getIndicatorChars();
  let msg = formatMessage(`${feature} is not implemented yet.`, "warning", {
    prefix: indicators.warning,
  });
  if (plannedPhase) {
    msg += "\n" + formatMessage(`Planned for ${plannedPhase}.`, "info", { indent: 1 });
  }
  return msg;
}

/** Formats a cancellation message. */
export function cancelled(operation?: string): string {
  const indicators = getIndicatorChars();
  const text = operation ? `${operation} cancelled.` : "Operation cancelled.";
  return formatMessage(text, "warning", { prefix: indicators.warning });
}
