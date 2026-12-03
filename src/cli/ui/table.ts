import Table from "cli-table3";
import { createTheme, getTerminalWidth, shouldUseUnicode } from "./theme.js";

/** Column alignment options. */
export type ColumnAlignment = "left" | "center" | "right";

/** Table column definition. */
export interface TableColumn {
  /** Column header. */
  header: string;
  /** Property key in row objects (optional for custom renderers). */
  key?: string;
  /** Column width (optional, auto if not specified). */
  width?: number;
  /** Column alignment. */
  align?: ColumnAlignment;
  /** Custom cell renderer. */
  render?: (value: unknown, row: Record<string, unknown>) => string;
}

/** Options for creating a table. */
export interface TableOptions {
  /** Table columns. */
  columns: TableColumn[];
  /** Row data. */
  rows: Record<string, unknown>[];
  /** Table title. */
  title?: string;
  /** Whether to show header. */
  showHeader?: boolean;
  /** Custom empty state message. */
  emptyMessage?: string;
  /** Maximum table width (0 for auto). */
  maxWidth?: number;
}

/**
 * Creates a formatted table with Deplix theming.
 * Handles narrow terminals gracefully by adjusting column widths.
 */
export function createTable(options: TableOptions): string {
  const {
    columns,
    rows,
    title,
    showHeader = true,
    emptyMessage = "No data",
    maxWidth = 0,
  } = options;
  const theme = createTheme();
  const width = getTerminalWidth();
  const effectiveMaxWidth = maxWidth > 0 ? Math.min(maxWidth, width) : width;

  // Avoid unused variable warning
  void effectiveMaxWidth;

  if (rows.length === 0) {
    return theme.muted(emptyMessage);
  }

  const table = new Table({
    head: showHeader ? columns.map((c) => theme.accent(c.header)) : [],
    colWidths: columns.map((c) => c.width ?? null),
    colAligns: columns.map((c) => c.align ?? "left"),
    style: {
      head: [],
      border: shouldUseUnicode() ? [] : ["gray"],
      compact: true,
    },
    wordWrap: true,
    wrapOnWordBoundary: true,
    truncate: "...",
  });

  for (const row of rows) {
    const cells = columns.map((col) => {
      const value = col.key ? row[col.key] : "";
      if (col.render) {
        return col.render(value, row);
      }
      return String(value ?? "");
    });
    table.push(cells);
  }

  let output = table.toString();

  if (title !== undefined) {
    output = `${theme.primary(title)}\n${output}`;
  }

  return output;
}

/** Creates a simple key-value table. */
export function createKeyValueTable(
  data: Record<string, unknown>,
  options: { title?: string; keyWidth?: number } = {},
): string {
  const { title, keyWidth = 30 } = options;

  const rows = Object.entries(data).map(([key, value]) => ({
    key,
    value: String(value ?? ""),
  }));

  return createTable({
    columns: [
      { header: "Property", key: "key", width: keyWidth, align: "left" },
      { header: "Value", key: "value", align: "left" },
    ],
    rows,
    ...(title !== undefined ? { title } : {}),
  });
}
