import { renderBanner, renderCompactBanner } from "../ui/banner.js";
import {
  info,
  success,
  warning,
  error,
  heading,
  subHeading,
  muted,
  keyValue,
  bulletList,
  featureStatus,
  emptyState,
  notImplemented,
  cancelled,
} from "../ui/messages.js";
import { createTable, createKeyValueTable } from "../ui/table.js";
import { renderStatusDisplay } from "../ui/status.js";
import { renderSummary, renderStatusList, renderProgressBar } from "../ui/summary.js";
import { type Spinner, createSpinner, withSpinner } from "../ui/spinner.js";
import { type CancellationToken } from "../utils/cancellation.js";

/** Human-readable output renderer interface. */
export interface HumanOutput {
  /** Renders the application banner. */
  banner: (version: string, workspace: string, compact?: boolean) => void;
  /** Renders a compact banner. */
  compactBanner: (version: string) => void;
  /** Outputs an info message. */
  info: (text: string, options?: Parameters<typeof info>[1]) => void;
  /** Outputs a success message. */
  success: (text: string, options?: Parameters<typeof success>[1]) => void;
  /** Outputs a warning message. */
  warning: (text: string, options?: Parameters<typeof warning>[1]) => void;
  /** Outputs an error message. */
  error: (text: string, options?: Parameters<typeof error>[1]) => void;
  /** Outputs a heading. */
  heading: (text: string) => void;
  /** Outputs a sub-heading. */
  subHeading: (text: string) => void;
  /** Outputs muted text. */
  muted: (text: string) => void;
  /** Outputs a key-value pair. */
  keyValue: (key: string, value: string) => void;
  /** Outputs a bullet list. */
  bulletList: (items: string[], severity?: "info" | "success" | "warning" | "error") => void;
  /** Outputs a feature status line. */
  featureStatus: (name: string, status: string, available?: boolean) => void;
  /** Outputs an empty state. */
  emptyState: (text: string, suggestion?: string) => void;
  /** Outputs a not-implemented message. */
  notImplemented: (feature: string, plannedPhase?: string) => void;
  /** Outputs a cancellation message. */
  cancelled: (operation?: string) => void;
  /** Creates a table. */
  table: (options: Parameters<typeof createTable>[0]) => string;
  /** Creates a key-value table. */
  keyValueTable: (
    data: Record<string, unknown>,
    options?: Parameters<typeof createKeyValueTable>[1],
  ) => string;
  /** Renders a summary panel. */
  summary: (options: Parameters<typeof renderSummary>[0]) => void;
  /** Renders a status display. */
  statusDisplay: (options: Parameters<typeof renderStatusDisplay>[0]) => string;
  /** Renders a status list. */
  statusList: (statuses: Parameters<typeof renderStatusList>[0]) => string;
  /** Renders a progress bar. */
  progressBar: (
    current: number,
    total: number,
    options?: Parameters<typeof renderProgressBar>[2],
  ) => string;
  /** Creates a spinner. */
  createSpinner: (
    options: Parameters<typeof createSpinner>[0],
    token?: CancellationToken,
  ) => Spinner;
  /** Runs an operation with a spinner. */
  withSpinner: <T>(
    text: string,
    operation: () => Promise<T>,
    token?: CancellationToken,
  ) => Promise<T>;
}

/** Creates a human-readable output renderer. */
export function createHumanOutput(): HumanOutput {
  return {
    banner: (version, workspace, compact) => {
      const output = compact ? renderCompactBanner(version) : renderBanner({ version, workspace });
      process.stdout.write(`${output}\n`);
    },
    compactBanner: (version) => {
      process.stdout.write(`${renderCompactBanner(version)}\n`);
    },
    info: (text, options) => process.stdout.write(`${info(text, options)}\n`),
    success: (text, options) => process.stdout.write(`${success(text, options)}\n`),
    warning: (text, options) => process.stdout.write(`${warning(text, options)}\n`),
    error: (text, options) => process.stderr.write(`${error(text, options)}\n`),
    heading: (text) => process.stdout.write(`${heading(text)}\n`),
    subHeading: (text) => process.stdout.write(`${subHeading(text)}\n`),
    muted: (text) => process.stdout.write(`${muted(text)}\n`),
    keyValue: (key, value) => process.stdout.write(`${keyValue(key, value)}\n`),
    bulletList: (items, severity) => process.stdout.write(`${bulletList(items, severity)}\n`),
    featureStatus: (name, status, available) =>
      process.stdout.write(`${featureStatus(name, status, available)}\n`),
    emptyState: (text, suggestion) => process.stdout.write(`${emptyState(text, suggestion)}\n`),
    notImplemented: (feature, plannedPhase) =>
      process.stdout.write(`${notImplemented(feature, plannedPhase)}\n`),
    cancelled: (operation) => process.stdout.write(`${cancelled(operation)}\n`),
    table: (options) => createTable(options),
    keyValueTable: (data, options) => createKeyValueTable(data, options),
    summary: (options) => process.stdout.write(`${renderSummary(options)}\n`),
    statusDisplay: (options) => renderStatusDisplay(options),
    statusList: (statuses) => renderStatusList(statuses),
    progressBar: (current, total, options) => renderProgressBar(current, total, options),
    createSpinner: (options, token) => createSpinner(options, token),
    withSpinner: async <T>(
      _text: string,
      operation: () => Promise<T>,
      _token?: CancellationToken,
    ) => withSpinner(_text, operation, _token),
  };
}

/** Creates a minimal output renderer for non-interactive/JSON modes. */
export function createMinimalOutput(): Partial<HumanOutput> {
  return {
    banner: () => {},
    compactBanner: () => {},
    info: (text) => process.stdout.write(`${text}\n`),
    success: (text) => process.stdout.write(`${text}\n`),
    warning: (text) => process.stdout.write(`${text}\n`),
    error: (text) => process.stderr.write(`${text}\n`),
    heading: (text) => process.stdout.write(`${text}\n`),
    subHeading: (text) => process.stdout.write(`${text}\n`),
    muted: (text) => process.stdout.write(`${text}\n`),
    keyValue: (key, value) => process.stdout.write(`${key}: ${value}\n`),
    bulletList: (items) => process.stdout.write(`${items.map((i) => `- ${i}`).join("\n")}\n`),
    featureStatus: (name, status, available) =>
      process.stdout.write(`${name} [${status}]${available ? "" : " (unavailable)"}\n`),
    emptyState: (text) => process.stdout.write(`${text}\n`),
    notImplemented: (feature, plannedPhase) => {
      let msg = `${feature} is not implemented yet.`;
      if (plannedPhase) msg += ` Planned for ${plannedPhase}.`;
      process.stdout.write(`${msg}\n`);
    },
    cancelled: (operation) =>
      process.stdout.write(`${operation ? operation + " " : ""}cancelled.\n`),
    table: (options) => createTable(options),
    keyValueTable: (data, options) => createKeyValueTable(data, options),
    summary: (options) => process.stdout.write(`${renderSummary({ ...options, boxed: false })}\n`),
    statusDisplay: (options) => renderStatusDisplay({ ...options, compact: true }),
    statusList: (statuses) => renderStatusList(statuses),
    progressBar: (current, total, options) => renderProgressBar(current, total, options),
    createSpinner: () => {
      // Return a no-op spinner
      const noop = {
        setText: () => {},
        succeed: () => {},
        fail: () => {},
        warn: () => {},
        info: () => {},
        stop: () => {},
        cancel: () => {},
        get ora() {
          return null;
        },
      };
      return noop as unknown as Spinner;
    },
    withSpinner: async <T>(_text: string, operation: () => Promise<T>) => operation(),
  };
}
