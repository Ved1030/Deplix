import { searchCommands } from "../../agent/commands.js";
import { safeText } from "../../agent/intelligence.js";
import type { AgentSession, Message, ToolDetails } from "../../agent/session.js";
import type { ScanProgress } from "../../scanner/types/index.js";
import {
  centerCells,
  centerStyled,
  formatDuration,
  layoutDraft,
  padCells,
  textWidth,
  truncateCells,
  wrapCells,
} from "./cells.js";
import type { Composer } from "./input.js";
import { canUseFullLogo, logoRows } from "./logo.js";
import {
  createTuiTheme,
  type PaintStyle,
  type Surface,
  type Tone,
  type TuiTheme,
} from "./theme.js";

export { wrapCells } from "./cells.js";

export type Screen = "welcome" | "workspace" | "mode" | "agent";

export interface ViewState {
  screen: Screen;
  startup: boolean;
  choice: number;
  palette: boolean;
  viewStart: number | undefined;
  notice: string;
  composer: Composer;
  overlay: Composer;
  branch: string | undefined;
}

export interface Frame {
  rows: string[];
  cursorRow: number;
  cursorColumn: number;
  pageSize: number;
  viewStart: number;
  latestStart: number;
}

const TAGLINE = "Detect. Diagnose. Fix. Deploy.";

// The renderer reserves the final column because writing a cell in the last
// column can leave some terminals in a pending-wrap state.
function contentWidth(columns: number): number {
  return Math.max(4, columns - 1);
}

interface ContentBounds {
  left: number;
  width: number;
}

function contentBounds(width: number): ContentBounds {
  const contentWidth = Math.max(4, Math.min(Math.floor(width * 0.95), width - 4));
  const left = Math.max(0, Math.floor((width - contentWidth) / 2));
  return { left, width: contentWidth };
}

function separator(theme: TuiTheme): string {
  return theme.unicode ? " · " : " | ";
}

interface Segment {
  text: string;
  style?: PaintStyle;
}

function lineOf(
  theme: TuiTheme,
  segments: readonly Segment[],
  width: number,
  options: { surface?: Surface; pad?: boolean } = {},
): string {
  let output = "";
  let used = 0;
  const surface = options.surface;
  for (const segment of segments) {
    const size = textWidth(segment.text);
    if (size === 0) {
      output += theme.paint(segment.text, segment.style);
      continue;
    }
    const remaining = width - used;
    if (size > remaining) {
      const clipped = truncateCells(segment.text, remaining, false);
      if (clipped) {
        output += theme.paint(
          clipped,
          surface ? { ...segment.style, surface } : { ...segment.style },
        );
        used += textWidth(clipped);
      }
      break;
    }
    output += theme.paint(
      segment.text,
      surface ? { ...segment.style, surface } : { ...segment.style },
    );
    used += size;
  }
  if (used < width) {
    const padding = " ".repeat(width - used);
    if (surface) output += theme.paint(padding, { surface });
    else if (options.pad) output += padding;
  }
  return output;
}

function surfaceRow(
  theme: TuiTheme,
  segments: readonly Segment[],
  width: number,
  surface: Surface,
  indent = 2,
): string {
  const inset = Math.max(0, Math.min(indent, Math.floor((width - 1) / 2)));
  const inner = Math.max(0, width - inset * 2);
  return (
    theme.paint(" ".repeat(inset), { surface }) +
    lineOf(theme, segments, inner, { surface }) +
    theme.paint(" ".repeat(inset), { surface })
  );
}

function accentRow(
  theme: TuiTheme,
  segments: readonly Segment[],
  width: number,
  surface: Surface,
  tone: Tone,
  indent = 1,
): string {
  const accent = theme.paint(theme.unicode ? "▌" : "|", { tone, surface });
  const inner = Math.max(0, width - 1);
  const inset = Math.max(0, Math.min(indent, inner));
  return (
    accent +
    theme.paint(" ".repeat(inset), { surface }) +
    lineOf(theme, segments, Math.max(0, inner - inset), { surface })
  );
}

function blankSurface(theme: TuiTheme, width: number, surface: Surface): string {
  return theme.paint(" ".repeat(Math.max(0, width)), { surface });
}

function centered(text: string, width: number): string {
  return centerCells(text, width);
}

function place(left: number, text: string): string {
  return left <= 0 ? text : " ".repeat(left) + text;
}

function hintText(theme: TuiTheme): string {
  return theme.unicode ? "↑↓ navigate   Enter select" : "Up/Down navigate   Enter select";
}

function shortcutText(width: number): string {
  return width >= 30 ? "ctrl+t mode    ctrl+p commands" : width >= 15 ? "ctrl+p commands" : "";
}

const inputDisplay = safeText;

function titleCase(value: string): string {
  return value
    .split(/[-\s]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const PHASE_LABELS: Readonly<Record<ScanProgress["phase"], string>> = {
  initializing: "Initializing scanner",
  discovery: "Indexing workspace files",
  parsing: "Parsing project configuration",
  "discovering-applications": "Discovering applications",
  detecting: "Running detectors",
  aggregating: "Aggregating intelligence",
  completed: "Finalizing",
  failed: "Scanner failed",
  cancelled: "Cancelling scan",
};

function progressLine(progress: ScanProgress, theme: TuiTheme): string {
  let line = PHASE_LABELS[progress.phase];
  if (progress.phase === "detecting" && progress.detectorsTotal > 0) {
    line += ` · ${progress.detectorsCompleted}/${progress.detectorsTotal} detectors`;
  } else if (
    (progress.phase === "discovery" || progress.phase === "parsing") &&
    progress.totalFiles > 0
  ) {
    line += ` · ${progress.filesProcessed}/${progress.totalFiles} files`;
  }
  return theme.unicode ? line : line.replace(/·/g, "|");
}

interface ToolCopy {
  running: string;
  complete: string;
  cancelled: string;
  failed: string;
}

const TOOL_COPY: Readonly<Record<ToolDetails["type"], ToolCopy>> = {
  diagnose: {
    running: "Analyzing project configuration",
    complete: "Diagnostics completed",
    cancelled: "Diagnostics cancelled",
    failed: "Diagnostics failed",
  },
  scan: {
    running: "Scanning workspace",
    complete: "Scan completed",
    cancelled: "Scan cancelled",
    failed: "Scan failed",
  },
  workspace: {
    running: "Opening workspace",
    complete: "Workspace ready",
    cancelled: "Workspace change cancelled",
    failed: "Workspace change failed",
  },
  config: {
    running: "Reading configuration",
    complete: "Configuration validated",
    cancelled: "Configuration read cancelled",
    failed: "Configuration read failed",
  },
};

function toolRows(
  theme: TuiTheme,
  message: Extract<Message, { kind: "tool" }>,
  active: ScanProgress | undefined,
  width: number,
): string[] {
  const details: ToolDetails | undefined = message.details;
  const type = details?.type;
  const copy = type ? TOOL_COPY[type] : undefined;
  const rows: string[] = [];
  if (message.status === "running") {
    const label = copy?.running ?? titleCase(type ?? "operation");
    rows.push(
      "  " +
        theme.paint(theme.unicode ? "◇ " : "* ", { tone: "accent" }) +
        theme.paint(label, { tone: "accent", bold: true }),
    );
    if (details?.workspace) {
      rows.push(
        "    " +
          theme.paint(truncateCells(safeText(details.workspace), width - 4), { tone: "muted" }),
      );
    }
    const progress = active ?? details?.progress;
    if (progress) {
      const label =
        type === "diagnose"
          ? progress.phase === "discovery"
            ? "Loading project intelligence"
            : `${progress.detectorsCompleted}/${progress.detectorsTotal} rules reviewed`
          : progressLine(progress, theme);
      rows.push("    " + theme.paint(label, { tone: "muted" }));
    }
    rows.push("");
    return rows;
  }

  const complete = message.status === "complete";
  const partial = message.status === "partial";
  const cancelled = message.status === "cancelled";
  const tone: Tone = complete ? "success" : partial || cancelled ? "warning" : "error";
  const symbol = theme.unicode
    ? complete
      ? "✓ "
      : partial
        ? "◐ "
        : cancelled
          ? "⊘ "
          : "× "
    : complete
      ? "[ok] "
      : partial
        ? "[partial] "
        : cancelled
          ? "[cancelled] "
          : "[failed] ";
  const label =
    message.status === "failed"
      ? (copy?.failed ?? "Operation failed")
      : cancelled
        ? (copy?.cancelled ?? "Operation cancelled")
        : partial
          ? type === "diagnose"
            ? "Diagnostics returned partial results"
            : "Scan returned partial results"
          : (copy?.complete ?? "Operation completed");
  const duration = details?.durationMs;
  const suffix = duration === undefined ? "" : ` · ${formatDuration(duration)}`;
  let line = label + (theme.unicode ? suffix : suffix.replace(/·/g, "|"));
  if (message.status === "failed" && details?.error) {
    line += `${theme.unicode ? " · " : " | "}${truncateCells(safeText(details.error), width - 8)}`;
  }
  rows.push("  " + theme.paint(symbol, { tone }) + theme.paint(line, { tone }));
  rows.push("");
  return rows;
}

function reportRows(
  theme: TuiTheme,
  message: Extract<Message, { kind: "report" }>,
  width: number,
): string[] {
  const rows: string[] = [];
  rows.push(
    "  " +
      theme.paint(theme.unicode ? "◆ " : "* ", { tone: "brand" }) +
      theme.paint(truncateCells(safeText(message.report.title), width - 4), {
        tone: "brand",
        bold: true,
      }),
  );
  for (const section of message.report.sections) {
    rows.push(
      "  " +
        theme.paint(truncateCells(safeText(section.label), width - 2), {
          tone: "brand",
          bold: true,
        }),
    );
    for (const row of section.rows) {
      const wrapped = wrapCells(safeText(row), Math.max(1, width - 4));
      for (const part of wrapped) rows.push("    " + theme.paint(part, { tone: "text" }));
    }
  }
  rows.push("");
  return rows;
}

function labeledRows(
  theme: TuiTheme,
  label: string,
  tone: Tone,
  text: string,
  width: number,
): string[] {
  const clean = safeText(text);
  const indent = textWidth(label) + 1;
  const wrapped = wrapCells(clean, Math.max(1, width - indent));
  const rows: string[] = [];
  wrapped.forEach((line, index) => {
    const prefix =
      index === 0 ? theme.paint(label, { tone, bold: true }) + " " : " ".repeat(indent);
    rows.push(prefix + line);
  });
  if (!wrapped.length) rows.push(theme.paint(label, { tone, bold: true }));
  rows.push("");
  return rows;
}

function messageRows(theme: TuiTheme, message: Message, width: number): string[] {
  const tone = "text";
  switch (message.kind) {
    case "user": {
      const lines = wrapCells(safeText(message.text), Math.max(1, width - 3));
      const rows = [
        accentRow(
          theme,
          [{ text: "You", style: { tone: "muted", bold: true } }],
          width,
          "user",
          "brand",
        ),
      ];
      for (const line of lines) {
        rows.push(accentRow(theme, [{ text: line, style: { tone } }], width, "user", "brand"));
      }
      rows.push("");
      return rows;
    }
    case "agent":
      return labeledRows(
        theme,
        theme.unicode ? "◆ Deplix" : "* Deplix",
        "brand",
        message.text,
        width,
      );
    case "system":
      return labeledRows(theme, theme.unicode ? "·" : "-", "subtle", message.text, width);
    case "warning":
      return labeledRows(theme, theme.unicode ? "!" : "!", "warning", message.text, width);
    case "error":
      return labeledRows(theme, theme.unicode ? "×" : "x", "error", message.text, width);
    case "report":
      return reportRows(theme, message, width);
    case "tool":
      return toolRows(theme, message, undefined, width);
  }
}

interface ComposerView {
  rows: string[];
  caretRow: number;
  caretColumn: number;
}

function composerMetadata(mode: "local" | "ai", theme: TuiTheme): string {
  const sep = separator(theme);
  return mode === "local"
    ? `Detection${sep}Local Rule Engine${sep}Free`
    : `Advanced AI${sep}Provider not connected`;
}

function buildComposer(
  theme: TuiTheme,
  editor: Composer,
  mode: "local" | "ai",
  width: number,
  maxLines: number,
  gap: boolean,
): ComposerView {
  const leftPad = Math.min(2, Math.max(0, width - 8));
  const rightPad = leftPad;
  const inner = Math.max(1, width - 1 - leftPad - rightPad);
  const accentTone: Tone = mode === "ai" ? "ai" : "brand";
  const surface: Surface = "raised";
  const accent = theme.paint(theme.unicode ? "▌" : "|", { tone: accentTone, surface });

  const full = inputDisplay(editor.text);
  const prefix = inputDisplay(editor.text.slice(0, editor.cursor));
  const {
    rows: lines,
    caretRow: caretLine,
    caretColumn,
  } = layoutDraft(full, Math.min(prefix.length, full.length), inner);
  const visible = Math.max(1, Math.min(maxLines, lines.length));
  const start = Math.max(0, Math.min(caretLine - visible + 1, lines.length - visible));
  const shown = lines.slice(start, start + visible);

  const rows: string[] = [];
  if (full.length === 0) {
    rows.push(accent + lineOf(theme, [{ text: " ".repeat(leftPad) }], width - 1, { surface }));
  }
  shown.forEach((line, index) => {
    const empty = full.length === 0;
    const content: Segment = empty
      ? {
          text:
            index === 0
              ? theme.unicode
                ? 'Ask Deplix... "Scan my project"'
                : 'Ask Deplix... "Scan my project"'
              : "",
          style: { tone: "muted" },
        }
      : { text: line, style: { tone: "text" } };
    rows.push(
      accent + lineOf(theme, [{ text: " ".repeat(leftPad) }, content], width - 1, { surface }),
    );
  });
  if (gap) {
    rows.push(accent + lineOf(theme, [{ text: " ".repeat(leftPad) }], width - 1, { surface }));
  }
  rows.push(
    accent +
      lineOf(
        theme,
        [
          { text: " ".repeat(leftPad) },
          { text: composerMetadata(mode, theme), style: { tone: "muted" } },
        ],
        width - 1,
        { surface },
      ),
  );

  return {
    rows,
    caretRow: caretLine - start + (full.length === 0 ? 1 : 0),
    caretColumn: leftPad + caretColumn,
  };
}

function workspacePanel(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  dense: boolean,
): string[] {
  const panelWidth = Math.min(Math.floor(width * 0.85), 76);
  const surface: Surface = "base";
  const rows: string[] = [];
  const options = ["Use current workspace", "Enter another workspace path", "Exit Deplix"];
  rows.push(
    surfaceRow(
      theme,
      [{ text: "Select a workspace", style: { tone: "brand", bold: true } }],
      panelWidth,
      surface,
    ),
  );
  rows.push(
    surfaceRow(
      theme,
      [
        { text: "Current  ", style: { tone: "muted" } },
        {
          text: truncateCells(safeText(session.workspace), panelWidth - 16),
          style: { tone: "text" },
        },
      ],
      panelWidth,
      surface,
    ),
  );
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  options.forEach((option, index) => {
    const selected = state.choice === index;
    const rowSurface: Surface = selected ? "selected" : surface;
    const marker = selected ? (theme.unicode ? "›" : ">") : " ";
    rows.push(
      surfaceRow(
        theme,
        [
          { text: marker, style: { tone: selected ? "brandBright" : "muted", bold: true } },
          { text: "  " },
          {
            text: option,
            style: { tone: selected ? "brandBright" : "text", bold: selected },
          },
        ],
        panelWidth,
        rowSurface,
      ),
    );
  });
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(theme, [{ text: hintText(theme), style: { tone: "muted" } }], panelWidth, surface),
  );
  return rows.map((row) => centered(row, width));
}

function modeCard(
  theme: TuiTheme,
  panelWidth: number,
  selected: boolean,
  current: boolean,
  title: string,
  description: string,
  tone: Tone,
  selectionSurface: Surface,
): string[] {
  const surface: Surface = selected ? selectionSurface : "base";
  const marker = selected ? (theme.unicode ? "›" : ">") : " ";
  const currentLabel = current ? (theme.unicode ? " · current" : " | current") : "";
  const descriptionLines = wrapCells(description, Math.max(1, panelWidth - 7));
  return [
    surfaceRow(
      theme,
      [
        { text: marker, style: { tone, bold: true } },
        { text: "  " },
        { text: title, style: { tone, bold: true } },
        { text: currentLabel, style: { tone: "muted" } },
      ],
      panelWidth,
      surface,
    ),
    ...descriptionLines.map((line) =>
      surfaceRow(
        theme,
        [{ text: "   " }, { text: line, style: { tone: "muted" } }],
        panelWidth,
        "base",
      ),
    ),
  ];
}

function modePanel(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  dense: boolean,
): string[] {
  const panelWidth = Math.min(Math.floor(width * 0.9), 80);
  const surface: Surface = "base";
  const rows: string[] = [];
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(
      theme,
      [{ text: "Working mode", style: { tone: "brand", bold: true } }],
      panelWidth,
      surface,
    ),
  );
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  const localSelected = state.choice === 0;
  const aiSelected = state.choice === 1;
  rows.push(
    ...modeCard(
      theme,
      panelWidth,
      localSelected,
      session.mode === "local",
      "Detection & Basic Fix",
      "Local rule-based intelligence. No API key required.",
      "brand",
      "selected",
    ),
  );
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    ...modeCard(
      theme,
      panelWidth,
      aiSelected,
      session.mode === "ai",
      "Advanced AI Agent",
      "AI-assisted deployment intelligence using your own API key. Provider execution is currently planned.",
      "ai",
      "selectedAi",
    ),
  );
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(
      theme,
      [
        {
          text: `${hintText(theme)}${theme.unicode ? "   Esc back" : "   Esc back"}`,
          style: { tone: "muted" },
        },
      ],
      panelWidth,
      surface,
    ),
  );
  if (!dense) rows.push(blankSurface(theme, panelWidth, surface));
  return rows.map((row) => centered(row, width));
}

function tipText(mode: "local" | "ai"): string {
  return mode === "local"
    ? "Tip  Use /scan to discover your project architecture."
    : "Tip  Local tools work without an API key. Provider execution is planned.";
}

function startupSurface(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  available: number,
  modeScreen: boolean,
): string[] {
  const dense = available < 18;
  const panel = modeScreen
    ? modePanel(theme, state, session, width, dense)
    : workspacePanel(theme, state, session, width, dense);
  const full = canUseFullLogo(width, available) && panel.length + 8 <= available;
  const logo = logoRows(theme, full).map((row) => centerStyled(row, width));
  const rows: string[] = [...logo, "", centered(theme.paint(TAGLINE, { tone: "muted" }), width)];
  rows.push("");
  rows.push(...panel);
  return rows;
}

function composerBlock(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  available: number,
): { rows: string[]; composerLeft: number; composerWidth: number; caret: ComposerView } {
  const bounds = contentBounds(width);
  const maxLines = Math.max(1, Math.min(8, Math.floor(available / 3)));
  const caret = buildComposer(
    theme,
    state.composer,
    session.mode,
    bounds.width,
    state.composer.text.length ? maxLines : 1,
    available >= 12,
  );
  return {
    rows: caret.rows.map((row) => place(bounds.left, row)),
    composerLeft: bounds.left,
    composerWidth: bounds.width,
    caret,
  };
}

function emptySession(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  const available = Math.max(1, height - 1);
  const bounds = contentBounds(width);
  const composer = composerBlock(theme, state, session, width, available);
  const full = canUseFullLogo(width, available) && composer.rows.length + 10 <= available;
  const logo = logoRows(theme, full).map((row) => centerStyled(row, width));
  const rows: string[] =
    available < 9
      ? []
      : [...logo, "", centered(theme.paint(TAGLINE, { tone: "muted" }), width), ""];
  const composerStart = rows.length;
  rows.push(...composer.rows);
  if (available >= rows.length + 2)
    rows.push("", place(bounds.left, theme.paint(shortcutText(bounds.width), { tone: "muted" })));
  if (available - rows.length >= 2) {
    rows.push("");
    rows.push(
      place(
        bounds.left,
        theme.paint(theme.unicode ? "● " : "* ", { tone: "brand" }) +
          theme.paint(tipText(session.mode), { tone: "muted" }),
      ),
    );
  }
  const top = Math.max(0, Math.floor((available - rows.length) / 2));
  const canvas: string[] = Array.from({ length: available }, () => "");
  rows.forEach((row, index) => {
    if (top + index < available) canvas[top + index] = row;
  });
  const caretRow = top + composerStart + composer.caret.caretRow;
  return {
    rows: [...canvas, footerRow(theme, state, session, width, bounds)],
    cursorRow: Math.min(height, caretRow + 1),
    cursorColumn: Math.min(width, composer.composerLeft + 1 + composer.caret.caretColumn + 1),
    pageSize: 0,
    viewStart: 0,
    latestStart: 0,
  };
}

function footerRow(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  _width: number,
  bounds: ContentBounds,
): string {
  const version = truncateCells(`v${session.version}`, bounds.width);
  const branch = state.branch ? `:${state.branch}` : "";
  const left = safeText(`${session.workspace}${branch}`);
  const rightWidth = textWidth(version);
  const gap = 2;
  const room = Math.max(0, bounds.width - rightWidth - gap);
  const leftText = truncateCells(left, room, theme.unicode);
  const used = textWidth(leftText) + rightWidth;
  return (
    place(bounds.left, "") +
    theme.paint(leftText, { tone: "muted" }) +
    " ".repeat(Math.max(0, bounds.width - used)) +
    theme.paint(version, { tone: "subtle" })
  );
}

function leftRightBounds(left: string, right: string, bounds: ContentBounds): string {
  const leftWidth = textWidth(left);
  const rightWidth = textWidth(right);
  if (leftWidth + rightWidth + 2 > bounds.width) return leftWidth <= bounds.width ? left : "";
  return place(bounds.left, left + " ".repeat(bounds.width - leftWidth - rightWidth) + right);
}

function conversationRows(theme: TuiTheme, session: AgentSession, width: number): string[] {
  const rows: string[] = [];
  for (const message of session.messages) {
    if (message.kind === "tool") {
      rows.push(...toolRows(theme, message, session.active?.progress, width));
    } else {
      rows.push(...messageRows(theme, message, width));
    }
  }
  return rows;
}

function activeSession(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  const available = Math.max(1, height - 1);
  const conversationWidth = Math.max(12, Math.min(width - 2, 100));
  const conversationLeft = Math.max(0, Math.floor((width - conversationWidth) / 2));
  const bounds = contentBounds(width);
  const composer = composerBlock(theme, state, session, width, available);
  const status = state.notice ? truncateCells(safeText(state.notice), bounds.width) : "";
  const remaining = height - composer.rows.length - 1;
  const showShortcuts = remaining >= 2;
  const showStatus = remaining >= 3;
  // Spend spare conversation rows on spacing, retaining at least one history row.
  const gaps = Math.max(0, Math.min(2, remaining - 3));
  const historyCapacity = remaining - Number(showStatus) - Number(showShortcuts) - gaps;
  const built = conversationRows(theme, session, conversationWidth);
  const historySpacer =
    showStatus && !status && historyCapacity > 1 && built.length > historyCapacity;
  const bodyHeight = historyCapacity - Number(historySpacer);
  const latestStart = Math.max(0, built.length - bodyHeight);
  const viewStart = Math.min(state.viewStart ?? latestStart, latestStart);
  const body: string[] = [];
  for (const row of built.slice(viewStart, viewStart + bodyHeight)) {
    body.push(place(conversationLeft, row));
  }
  while (body.length < bodyHeight) body.push("");
  const scrolled = viewStart < latestStart;
  const hidden = built.length > bodyHeight;
  const statusLine = status
    ? place(bounds.left, theme.paint(status, { tone: "warning" }))
    : scrolled
      ? place(
          bounds.left,
          theme.paint(
            theme.unicode ? "Older messages · PgDn for latest" : "Older messages | PgDn for latest",
            { tone: "muted" },
          ),
        )
      : hidden
        ? place(
            bounds.left,
            theme.paint(
              theme.unicode ? "Older messages · PgUp to review" : "Older messages | PgUp to review",
              { tone: "muted" },
            ),
          )
        : "";
  const shortcuts = leftRightBounds(
    theme.paint(theme.unicode ? "ctrl+t mode   ctrl+p commands" : "ctrl+t mode   ctrl+p commands", {
      tone: "muted",
    }),
    theme.paint(theme.unicode ? "enter send · ctrl+j newline" : "enter send | ctrl+j newline", {
      tone: "subtle",
    }),
    bounds,
  );
  const composerStart = historyCapacity + Number(showStatus);
  const caretRow = composerStart + composer.caret.caretRow;
  return {
    rows: [
      ...body,
      ...(showStatus ? [statusLine] : []),
      ...(historySpacer ? [""] : []),
      ...composer.rows,
      ...(gaps >= 1 ? [""] : []),
      ...(showShortcuts ? [shortcuts] : []),
      ...(gaps === 2 ? [""] : []),
      footerRow(theme, state, session, width, bounds),
    ],
    cursorRow: Math.min(height, caretRow + 1),
    cursorColumn: Math.min(width, composer.composerLeft + 1 + composer.caret.caretColumn + 1),
    pageSize: bodyHeight,
    viewStart,
    latestStart,
  };
}

function paletteView(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  const matches = searchCommands(state.overlay.text);
  const selected = Math.max(0, Math.min(state.choice, Math.max(0, matches.length - 1)));
  const panelWidth = Math.min(width, 78);
  const panelLeft = Math.max(0, Math.floor((width - panelWidth) / 2));
  const canvasHeight = Math.max(1, height - 1);
  const listHeight = Math.max(1, Math.min(matches.length || 1, canvasHeight - 7));
  const first = Math.max(
    0,
    Math.min(selected - listHeight + 1, Math.max(0, matches.length - listHeight)),
  );
  const nameWidth = Math.min(
    20,
    Math.max(
      8,
      ...matches.slice(first, first + listHeight).map((command) => command.name.length + 1),
    ),
  );
  const surface: Surface = "base";
  const rows: string[] = [];
  rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(
      theme,
      [
        { text: "Commands", style: { tone: "brand", bold: true } },
        { text: "  /", style: { tone: "subtle" } },
      ],
      panelWidth,
      surface,
    ),
  );
  const query = inputDisplay(state.overlay.text).replace(/\n/g, " ");
  const caret = textWidth(
    inputDisplay(state.overlay.text.slice(0, state.overlay.cursor)).replace(/\n/g, " "),
  );
  const searchWidth = Math.max(4, panelWidth - 4 - textWidth("Search "));
  const searchLine = query.length
    ? query
    : theme.unicode
      ? "Search commands..."
      : "Search commands...";
  rows.push(
    surfaceRow(
      theme,
      [
        { text: theme.unicode ? "❯ " : "> ", style: { tone: "brand" } },
        { text: "Search ", style: { tone: "muted" } },
        {
          text: truncateCells(searchLine, searchWidth),
          style: { tone: query.length ? "text" : "subtle" },
        },
      ],
      panelWidth,
      "raised",
    ),
  );
  rows.push(blankSurface(theme, panelWidth, surface));
  if (!matches.length) {
    rows.push(
      surfaceRow(
        theme,
        [{ text: "No matching commands", style: { tone: "muted" } }],
        panelWidth,
        surface,
      ),
    );
    for (let index = 1; index < listHeight; index++) {
      rows.push(blankSurface(theme, panelWidth, surface));
    }
  } else {
    matches.slice(first, first + listHeight).forEach((command, index) => {
      const absolute = first + index;
      const isSelected = absolute === selected;
      const disabled = "phase" in command && command.phase !== undefined;
      const rowSurface: Surface = isSelected ? "selected" : surface;
      const marker = isSelected ? (theme.unicode ? "›" : ">") : " ";
      const name = `/${command.name}${"argument" in command && command.argument ? ` [${command.argument}]` : ""}`;
      rows.push(
        surfaceRow(
          theme,
          [
            { text: marker, style: { tone: isSelected ? "brandBright" : "subtle", bold: true } },
            { text: " " },
            {
              text: padCells(truncateCells(name, nameWidth), nameWidth),
              style: { tone: isSelected ? "brandBright" : "text", bold: isSelected },
            },
            { text: "  " },
            {
              text: truncateCells(command.description, Math.max(4, panelWidth - nameWidth - 12)),
              style: { tone: "muted" },
            },
            ...(disabled
              ? [
                  {
                    text: `  Phase ${command.phase}`,
                    style: { tone: "warning" as Tone },
                  },
                ]
              : []),
          ],
          panelWidth,
          rowSurface,
        ),
      );
    });
    for (let index = matches.slice(first, first + listHeight).length; index < listHeight; index++) {
      rows.push(blankSurface(theme, panelWidth, surface));
    }
  }
  rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(
      theme,
      [
        {
          text: theme.unicode
            ? "↑↓ navigate · Enter select · Esc close"
            : "Up/Down navigate | Enter select | Esc close",
          style: { tone: "muted" },
        },
      ],
      panelWidth,
      surface,
    ),
  );
  rows.push(blankSurface(theme, panelWidth, surface));
  const top = Math.max(0, Math.floor((canvasHeight - rows.length) / 2));
  const canvas: string[] = Array.from({ length: canvasHeight }, () => "");
  rows.forEach((row, index) => {
    if (top + index < canvasHeight) canvas[top + index] = place(panelLeft, row);
  });
  const searchRow = 2;
  const visibleCaret = Math.min(caret, searchWidth);
  const bounds = contentBounds(width);
  return {
    rows: [...canvas, footerRow(theme, state, session, width, bounds)],
    cursorRow: Math.min(canvasHeight, top + searchRow + 1),
    cursorColumn: Math.min(width, panelLeft + 2 + 2 + textWidth("Search ") + visibleCaret + 1),
    pageSize: listHeight,
    viewStart: first,
    latestStart: Math.max(0, matches.length - listHeight),
  };
}

function workspaceView(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  const panelWidth = Math.min(width, 72);
  const panelLeft = Math.max(0, Math.floor((width - panelWidth) / 2));
  const surface: Surface = "base";
  const rows: string[] = [];
  rows.push(blankSurface(theme, panelWidth, surface));
  rows.push(
    surfaceRow(
      theme,
      [{ text: "Change workspace", style: { tone: "brand", bold: true } }],
      panelWidth,
      surface,
    ),
  );
  rows.push(
    surfaceRow(
      theme,
      [
        { text: "Current  ", style: { tone: "muted" } },
        {
          text: truncateCells(safeText(session.workspace), panelWidth - 16),
          style: { tone: "text" },
        },
      ],
      panelWidth,
      surface,
    ),
  );
  rows.push(blankSurface(theme, panelWidth, surface));
  const text = inputDisplay(state.overlay.text);
  const prefix = inputDisplay(state.overlay.text.slice(0, state.overlay.cursor));
  const {
    rows: lines,
    caretRow: caretLine,
    caretColumn,
  } = layoutDraft(text, prefix.length, Math.max(1, panelWidth - 12));
  const visibleCount = Math.max(1, Math.min(3, height - 9));
  const start = Math.max(0, caretLine - visibleCount + 1);
  const visible = lines.slice(start, start + visibleCount);
  visible.forEach((line, index) => {
    rows.push(
      accentRow(
        theme,
        [
          { text: index === 0 ? "Path  " : "      ", style: { tone: "muted" } },
          {
            text: line || (index === 0 ? "Enter a directory path" : ""),
            style: { tone: line ? "text" : "subtle" },
          },
        ],
        panelWidth,
        "raised",
        "brand",
        2,
      ),
    );
  });
  rows.push(blankSurface(theme, panelWidth, surface));
  if (state.notice) {
    rows.push(
      surfaceRow(
        theme,
        [{ text: truncateCells(state.notice, panelWidth - 4), style: { tone: "error" } }],
        panelWidth,
        "danger",
      ),
    );
  }
  rows.push(
    surfaceRow(
      theme,
      [{ text: "Enter confirm · Esc back", style: { tone: "muted" } }],
      panelWidth,
      surface,
    ),
  );
  rows.push(blankSurface(theme, panelWidth, surface));
  const canvasHeight = Math.max(1, height - 1);
  const top = Math.max(0, Math.floor((canvasHeight - rows.length) / 2));
  const canvas: string[] = Array.from({ length: canvasHeight }, () => "");
  rows.forEach((row, index) => {
    if (top + index < canvasHeight) canvas[top + index] = place(panelLeft, row);
  });
  const bounds = contentBounds(width);
  return {
    rows: [...canvas, footerRow(theme, state, session, width, bounds)],
    cursorRow: Math.min(canvasHeight, top + 5 + caretLine - start),
    cursorColumn: Math.min(
      width,
      panelLeft + 1 + 2 + 6 + Math.min(caretColumn, Math.max(0, panelWidth - 14)) + 1,
    ),
    pageSize: 0,
    viewStart: 0,
    latestStart: 0,
  };
}

function modeView(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  if (state.startup) {
    const available = Math.max(1, height - 1);
    const rows = startupSurface(theme, state, session, width, available, true);
    const top = Math.max(0, Math.floor((available - rows.length) / 2));
    const canvas: string[] = Array.from({ length: available }, () => "");
    rows.forEach((row, index) => {
      if (top + index < available) canvas[top + index] = row;
    });
    const bounds = contentBounds(width);
    return {
      rows: [...canvas, footerRow(theme, state, session, width, bounds)],
      cursorRow: height,
      cursorColumn: 1,
      pageSize: 0,
      viewStart: 0,
      latestStart: 0,
    };
  }
  const panelWidth = Math.max(24, Math.min(width - 2, 80));
  const panelLeft = Math.max(0, Math.floor((width - panelWidth) / 2));
  const rows = modePanel(theme, state, session, panelWidth, height - 1 < 18);
  const top = Math.max(0, Math.floor((height - 1 - rows.length) / 2));
  const canvas: string[] = Array.from({ length: Math.max(1, height - 1) }, () => "");
  rows.forEach((row, index) => {
    if (top + index < canvas.length) canvas[top + index] = place(panelLeft, row);
  });
  const bounds = contentBounds(width);
  return {
    rows: [...canvas, footerRow(theme, state, session, width, bounds)],
    cursorRow: height,
    cursorColumn: 1,
    pageSize: 0,
    viewStart: 0,
    latestStart: 0,
  };
}

function welcomeView(
  theme: TuiTheme,
  state: ViewState,
  session: AgentSession,
  width: number,
  height: number,
): Frame {
  const available = Math.max(1, height - 1);
  const rows = startupSurface(theme, state, session, width, available, false);
  const top = Math.max(0, Math.floor((available - rows.length) / 2));
  const canvas: string[] = Array.from({ length: available }, () => "");
  rows.forEach((row, index) => {
    if (top + index < available) canvas[top + index] = row;
  });
  const bounds = contentBounds(width);
  return {
    rows: [...canvas, footerRow(theme, state, session, width, bounds)],
    cursorRow: height,
    cursorColumn: 1,
    pageSize: 0,
    viewStart: 0,
    latestStart: 0,
  };
}

/** Renders one complete terminal frame at the requested size. */
export function renderFrame(
  state: ViewState,
  session: AgentSession,
  columns: number,
  height: number,
  color: boolean,
  unicode: boolean,
  colorSupport = color ? 1 : 0,
  background: "light" | "dark" = "dark",
): Frame & { baseStyle: string } {
  const width = contentWidth(columns);
  const rows = Math.max(3, height);
  const theme = createTuiTheme({
    color,
    unicode,
    colorSupport,
    background,
  });
  const styles = [theme.surface("base"), theme.tone("text")].filter(Boolean);
  const baseStyle = styles.length ? `\x1b[${styles.join(";")}m` : "";
  const frame =
    state.screen === "welcome"
      ? welcomeView(theme, state, session, width, rows)
      : state.screen === "mode"
        ? modeView(theme, state, session, width, rows)
        : state.screen === "workspace"
          ? workspaceView(theme, state, session, width, rows)
          : state.palette
            ? paletteView(theme, state, session, width, rows)
            : session.messages.length === 0 && session.inputHistory.length === 0
              ? emptySession(theme, state, session, width, rows)
              : activeSession(theme, state, session, width, rows);
  return {
    ...frame,
    rows: frame.rows.map((row) => truncateCells(row, width, theme.unicode)),
    baseStyle,
  };
}
