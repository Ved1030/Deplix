import { describe, expect, it } from "vitest";
import { AgentSession, type Message } from "../../src/agent/session.js";
import { Composer } from "../../src/cli/tui/input.js";
import { renderFrame, type ViewState } from "../../src/cli/tui/view.js";
import { layoutDraft, stripAnsi, textWidth } from "../../src/cli/tui/cells.js";
import type { ScanProgress } from "../../src/scanner/types/index.js";
import { createMockCliContext } from "../helpers/fixtures.js";

function viewState(overrides: Partial<ViewState> = {}): ViewState {
  return {
    screen: "welcome",
    startup: true,
    choice: 0,
    palette: false,
    viewStart: undefined,
    notice: "",
    composer: new Composer(),
    overlay: new Composer(),
    branch: undefined,
    ...overrides,
  };
}

function session(): AgentSession {
  return new AgentSession(createMockCliContext(), () => undefined);
}

describe("composed TUI frames", () => {
  it("fits the black viewport, selections, overlays and editable cursor at each supported size", async () => {
    const agent = session();
    const draft = new Composer();
    draft.replace("界".repeat(42) + "\n" + "Indented draft");
    const active = session();
    await active.submit("/help");
    const states = [
      viewState(),
      viewState({ screen: "mode", choice: 1 }),
      viewState({ screen: "workspace", overlay: draft }),
      viewState({ screen: "agent", startup: false }),
      viewState({ screen: "agent", startup: false, composer: draft }),
      viewState({ screen: "agent", startup: false, palette: true }),
    ];
    for (const columns of [60, 80, 100, 120, 160]) {
      for (const height of [14, 24, 30, 40]) {
        for (const state of states) {
          const frame = renderFrame(
            state,
            state.composer === draft ? active : agent,
            columns,
            height,
            true,
            true,
            3,
            "dark",
          );
          expect(frame.baseStyle).toContain("48;2;0;0;0");
          expect(frame.rows).toHaveLength(height);
          expect(frame.rows.every((row) => textWidth(row) < columns)).toBe(true);
          expect(frame.rows.filter((row) => row.includes("v0.1.0"))).toHaveLength(1);
          expect(frame.rows.at(-1)).toContain("v0.1.0");
          if (state.screen === "mode") expect(frame.rows.join("\n")).toContain("Advanced AI Agent");
          if (state.screen === "agent" && !state.palette) {
            expect(frame.rows[frame.cursorRow - 1]).toContain("48;2;28;28;28");
          }
        }
      }
    }
  });
  it("keeps the caret on the same hard-wrapped row as the following grapheme", () => {
    expect(layoutDraft("ab 界c", 3, 4)).toEqual({
      rows: ["ab ", "界c"],
      caretRow: 1,
      caretColumn: 0,
    });
    expect(layoutDraft("á界", 3, 3)).toEqual({
      rows: ["á界", ""],
      caretRow: 1,
      caretColumn: 0,
    });
  });

  it("positions the caret on an editable workspace row even after a long path wraps", () => {
    const state = viewState({ screen: "workspace" });
    state.overlay.replace("directory/".repeat(22) + "last");
    const frame = renderFrame(state, session(), 60, 12, true, true, 3);
    expect(stripAnsi(frame.rows[frame.cursorRow - 1] ?? "")).toContain("last");
    expect(frame.rows.every((row) => textWidth(row) <= 59)).toBe(true);
  });

  it("shows a usable composer in a short terminal without drawing over the footer", () => {
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false }),
      session(),
      60,
      7,
      false,
      true,
    );
    expect(frame.rows[frame.cursorRow - 1]).toContain("Ask Deplix");
    expect(frame.rows.at(-1)).toContain("v0.1.0");
  });

  it("keeps the composer at the bottom after clearing an active conversation", async () => {
    const active = session();
    await active.submit("/help");
    await active.submit("/clear");
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false }),
      active,
      80,
      24,
      false,
      true,
    );
    expect(frame.rows.join("\n")).not.toContain("████");
    expect(frame.cursorRow).toBe(18);
  });
  it("renders the full centered wordmark and workspace chooser", () => {
    const frame = renderFrame(viewState(), session(), 80, 24, false, true);
    const text = frame.rows.join("\n");
    expect(frame.rows).toHaveLength(24);
    expect(text).toContain("████");
    expect(text).toContain("Detect. Diagnose. Fix. Deploy.");
    expect(text).toContain("Select a workspace");
    expect(text).toContain("/test/project");
    expect(text).toContain("v0.1.0");
    expect(frame.cursorRow).toBe(24);
  });

  it("falls back to the compact wordmark on narrow terminals", () => {
    const text = renderFrame(viewState(), session(), 50, 18, false, true).rows.join("\n");
    expect(text).toContain("DEPLIX.AI");
    expect(text).not.toContain("████");
    expect(text).toContain("Use current workspace");
  });

  it("renders an ASCII, colorless frame without escape sequences", () => {
    const frame = renderFrame(viewState(), session(), 80, 24, false, false);
    const text = frame.rows.join("\n");
    expect(text).toContain("#");
    expect(text).not.toContain("█");
    expect(text).toContain(">");
    expect(text).not.toContain("\x1b");
  });

  it("shows mode cards with wrapped copy and active selection surfaces", () => {
    const frame = renderFrame(
      viewState({ screen: "mode", choice: 1 }),
      session(),
      80,
      24,
      true,
      true,
      3,
    );
    const text = frame.rows.join("\n");
    expect(text).toContain("Working mode");
    expect(text).toContain("Detection & Basic Fix");
    expect(text).toContain("Advanced AI Agent");
    expect(text).toContain("Provider");
    expect(text).toContain("execution is currently planned.");
    expect(text).toContain("48;2;38;38;38");
    expect(text).toContain("38;2;167;139;250");
    expect(text).not.toContain("48;2;28;28;28");
  });

  it("uses light surfaces only when the caller requests a light background", () => {
    const light = renderFrame(
      viewState({ screen: "agent", startup: false }),
      session(),
      80,
      24,
      true,
      true,
      3,
      "light",
    );
    expect(light.baseStyle).toContain("48;2;255;255;255");
    expect(light.rows.join("\n")).toContain("48;2;227;233;236");
    expect(light.rows.join("\n")).not.toContain("48;2;28;28;28");
  });

  it("keeps limited-color terminals on their native background", () => {
    const basic = renderFrame(
      viewState({ screen: "mode" }),
      session(),
      80,
      24,
      true,
      true,
      1,
    ).rows.join("\n");
    expect(basic).toContain("\x1b[");
    expect(basic).not.toContain("48;");
    expect(basic).toContain("Detection & Basic Fix");
  });

  it("renders the workspace overlay with validation notices", () => {
    const overlay = new Composer();
    overlay.replace("packages/web");
    const text = renderFrame(
      viewState({ screen: "workspace", overlay, notice: "Workspace could not be opened." }),
      session(),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(text).toContain("Change workspace");
    expect(text).toContain("packages/web");
    expect(text).toContain("Workspace could not be opened.");
    expect(text).toContain("Enter confirm");
  });

  it("renders an empty agent session with a centered composer and branch footer", async () => {
    const value = session();
    value.setMode("local");
    value.resetConversation();
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false, branch: "main" }),
      value,
      80,
      24,
      false,
      true,
    );
    const text = frame.rows.join("\n");
    expect(frame.rows).toHaveLength(24);
    expect(text).toContain('Ask Deplix... "Scan my project"');
    expect(text).toContain("Detection · Local Rule Engine · Free");
    expect(text).toContain("Tip  Use /scan");
    expect(text).toContain("/test/project:main");
    expect(frame.cursorColumn).toBeGreaterThan(1);
  });

  it("keeps conversation, status, composer, shortcuts and footer visible together", async () => {
    const value = session();
    await value.submit("/status");
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false, branch: "feature/ui" }),
      value,
      60,
      12,
      false,
      true,
    );
    const text = frame.rows.join("\n");
    expect(frame.rows).toHaveLength(12);
    expect(text).toContain("Deplix");
    expect(text).toContain("Local rule engine");
    expect(text).toContain("Ask Deplix");
    expect(text).toContain("ctrl+t mode");
    expect(text).toContain("/test/project:feature/ui");
  });

  it("scrolls history while keeping the composer in the frame", async () => {
    const value = session();
    for (let index = 0; index < 10; index++) await value.submit("/help");
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false, viewStart: 0 }),
      value,
      80,
      18,
      false,
      true,
    );
    const text = frame.rows.join("\n");
    expect(frame.rows).toHaveLength(18);
    expect(frame.latestStart).toBeGreaterThan(0);
    expect(frame.viewStart).toBe(0);
    expect(text).toContain("Older messages · PgDn for latest");
    expect(text).toContain("Ask Deplix");
    // Status line is now aligned to composer left edge (2 spaces at 80 columns)
    expect(frame.rows[frame.cursorRow - 4]).toBe("  Older messages · PgDn for latest");
    expect(frame.rows[frame.cursorRow - 3]).toBe("");
    expect(frame.rows[frame.cursorRow - 2]).toContain("▌"); // padding line with accent
    expect(frame.rows[frame.cursorRow - 1]).toContain("Ask Deplix");
  });

  it.each([
    [60, 14],
    [80, 24],
    [160, 40],
  ])(
    "keeps both bottom gaps while the composer grows upward at %i × %i",
    async (columns, height) => {
      const value = session();
      await value.submit("/help");
      const state = viewState({ screen: "agent", startup: false, branch: "main", viewStart: 0 });
      const render = () => renderFrame(state, value, columns, height, false, true);
      state.composer.replace("draft");
      const single = render();
      state.composer.replace("draft\nsecond\nthird");
      const multiline = render();
      for (const frame of [single, multiline]) {
        expect(frame.rows).toHaveLength(height);
        expect(frame.rows.at(-5)).toContain("Local Rule Engine");
        expect(frame.rows.at(-4)).toBe("");
        expect(frame.rows.at(-3)).toContain("ctrl+p commands");
        expect(frame.rows.at(-2)).toBe("");
        // Footer is now aligned to composer bounds
        const width = Math.max(4, columns - 1);
        const contentWidth = Math.max(4, Math.min(Math.floor(width * 0.95), width - 4));
        const boundsLeft = Math.max(0, Math.floor((width - contentWidth) / 2));
        const expectedFooterPrefix = " ".repeat(boundsLeft) + "/test/project:main";
        expect(frame.rows.at(-1)).toMatch(
          new RegExp(
            `^${expectedFooterPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+v0\\.1\\.0$`,
          ),
        );
        expect(textWidth(frame.rows.at(-1) ?? "")).toBe(boundsLeft + contentWidth);
        expect(frame.viewStart).toBe(0);
      }
      expect(multiline.pageSize).toBe(single.pageSize - 2);
      expect(multiline.rows[multiline.cursorRow - 1]).toContain("third");
    },
  );

  it("drops decorative gaps before clipping the composer or footer in a very short terminal", async () => {
    const value = session();
    await value.submit("/status");
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false }),
      value,
      60,
      6,
      false,
      true,
    );
    expect(frame.rows).toHaveLength(6);
    expect(frame.rows[frame.cursorRow - 1]).toContain("Ask Deplix");
    expect(frame.rows.at(-2)).toContain("ctrl+p commands");
    expect(frame.rows.at(-1)).toContain("v0.1.0");
    expect(frame.pageSize).toBe(1);
  });

  it("renders a filtered command palette with a visible selection", () => {
    const overlay = new Composer();
    overlay.replace("scan");
    const frame = renderFrame(
      viewState({ screen: "agent", startup: false, palette: true, overlay }),
      session(),
      80,
      24,
      false,
      true,
    );
    const text = frame.rows.join("\n");
    expect(frame.rows).toHaveLength(24);
    expect(text).toContain("Commands");
    expect(text).toContain("Search scan");
    expect(text).toContain("/scan");
    expect(text).toContain("Refresh project intelligence");
    expect(text).toContain("› /scan");
    expect(frame.pageSize).toBeGreaterThan(0);
  });
});

function frameSession(
  messages: Message[],
  options: {
    mode?: "local" | "ai";
    active?: { progress?: ScanProgress } | undefined;
    workspace?: string;
    version?: string;
  } = {},
): AgentSession {
  return {
    messages,
    inputHistory: [],
    active: options.active,
    mode: options.mode ?? "local",
    workspace: options.workspace ?? "/test/project",
    version: options.version ?? "0.1.0",
  } as unknown as AgentSession;
}

function progress(overrides: Partial<ScanProgress> = {}): ScanProgress {
  return {
    phase: "discovery",
    filesProcessed: 2,
    totalFiles: 5,
    detectorsCompleted: 1,
    detectorsTotal: 4,
    elapsedMs: 10,
    ...overrides,
  };
}

function toolMessage(
  status: "running" | "complete" | "partial" | "cancelled" | "failed",
  details: {
    type: "scan" | "workspace" | "config";
    workspace?: string;
    durationMs?: number;
    progress?: ScanProgress;
    error?: string;
  },
  id = 1,
): Message {
  return {
    kind: "tool",
    id,
    operationId: id,
    status,
    text: "",
    details: {
      type: details.type,
      workspace: details.workspace ?? "/test/project",
      started: 0,
      ...(details.durationMs === undefined ? {} : { durationMs: details.durationMs }),
      ...(details.progress === undefined ? {} : { progress: details.progress }),
      ...(details.error === undefined ? {} : { error: details.error }),
    },
  };
}

describe("conversation rendering details", () => {
  it("renders running operations with phase progress", () => {
    const scan = toolMessage("running", { type: "scan" });
    const discovery = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([scan], { active: { progress: progress() } }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(discovery).toContain("Scanning workspace");
    expect(discovery).toContain("Indexing workspace files");
    expect(discovery).toContain("2/5 files");

    const parsing = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([scan], {
        active: { progress: progress({ phase: "parsing", filesProcessed: 1, totalFiles: 4 }) },
      }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(parsing).toContain("Parsing project configuration");
    expect(parsing).toContain("1/4 files");

    const detecting = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([scan], {
        active: {
          progress: progress({ phase: "detecting", detectorsCompleted: 3, detectorsTotal: 10 }),
        },
      }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(detecting).toContain("3/10 detectors");

    const initializing = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([scan], { active: { progress: progress({ phase: "initializing" }) } }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(initializing).toContain("Initializing scanner");

    const config = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession(
        [toolMessage("running", { type: "config", progress: progress({ phase: "completed" }) })],
        {
          active: { progress: progress({ phase: "completed" }) },
        },
      ),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(config).toContain("Reading configuration");
    expect(config).toContain("Finalizing");
  });

  it("renders every terminal operation outcome", () => {
    const cases: Array<{
      status: "complete" | "partial" | "cancelled" | "failed";
      details: Parameters<typeof toolMessage>[1];
      expected: string[];
    }> = [
      {
        status: "complete",
        details: { type: "scan", durationMs: 12 },
        expected: ["Scan completed", "12 ms", "✓"],
      },
      {
        status: "partial",
        details: { type: "scan", durationMs: 1500 },
        expected: ["Scan returned partial results", "1.50 s", "◐"],
      },
      {
        status: "cancelled",
        details: { type: "workspace" },
        expected: ["Workspace change cancelled", "⊘"],
      },
      {
        status: "failed",
        details: { type: "config", error: "invalid configuration" },
        expected: ["Configuration read failed", "×", "invalid configuration"],
      },
    ];
    for (const item of cases) {
      const text = renderFrame(
        viewState({ screen: "agent", startup: false }),
        frameSession([toolMessage(item.status, item.details)]),
        100,
        24,
        false,
        true,
      ).rows.join("\n");
      for (const expected of item.expected) expect(text).toContain(expected);
    }
  });

  it("renders user, agent, system, warning, error and report messages", () => {
    const messages: Message[] = [
      { kind: "user", id: 1, text: "Scan my project" },
      { kind: "agent", id: 2, text: "Working on it." },
      { kind: "system", id: 3, text: "Mode changed" },
      { kind: "warning", id: 4, text: "Careful" },
      { kind: "error", id: 5, text: "Boom" },
      {
        kind: "report",
        id: 6,
        report: {
          title: "Project intelligence",
          sections: [
            { label: "Applications", rows: ["Web  Next.js"] },
            { label: "Empty", rows: [] },
          ],
        },
      },
    ];
    const text = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession(messages),
      100,
      50,
      false,
      true,
    ).rows.join("\n");
    expect(text).toContain("You");
    expect(text).toContain("◆ Deplix");
    expect(text).toContain("Working on it.");
    expect(text).toContain("Mode changed");
    expect(text).toContain("! Careful");
    expect(text).toContain("× Boom");
    expect(text).toContain("Project intelligence");
    expect(text).toContain("Web  Next.js");
  });

  it("uses ASCII symbols and separators in the active session", () => {
    const text = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([
        { kind: "user", id: 1, text: "hello" },
        toolMessage("complete", { type: "scan", durationMs: 5 }, 2),
      ]),
      80,
      24,
      false,
      false,
    ).rows.join("\n");
    expect(text).toContain("| You");
    expect(text).toContain("[ok]");
    expect(text).toContain("Detection | Local Rule Engine | Free");
    expect(text).toContain("enter send | ctrl+j newline");
  });

  it("renders AI mode metadata and non-startup mode screens", () => {
    const ai = renderFrame(
      viewState({ screen: "agent", startup: false }),
      frameSession([], { mode: "ai" }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(ai).toContain("Advanced AI · Provider not connected");

    const mode = renderFrame(
      viewState({ screen: "mode", startup: false, choice: 1 }),
      frameSession([], { mode: "ai" }),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(mode).toContain("Working mode");
    expect(mode).toContain("Advanced AI Agent");
    expect(mode).toContain("/test/project");
  });

  it("renders dense startup layouts on short terminals", () => {
    const workspace = renderFrame(viewState(), session(), 70, 14, false, true).rows.join("\n");
    expect(workspace).toContain("Select a workspace");
    expect(workspace).toContain("Use current workspace");
    expect(workspace).toContain("/test/project");

    const mode = renderFrame(
      viewState({ screen: "mode" }),
      session(),
      70,
      14,
      false,
      true,
    ).rows.join("\n");
    expect(mode).toContain("Working mode");
    expect(mode).toContain("AI-assisted");
  });

  it("shows the palette empty state and disabled command phases", () => {
    const overlay = new Composer();
    overlay.replace("nothing-matches");
    const empty = renderFrame(
      viewState({ screen: "agent", startup: false, palette: true, overlay }),
      session(),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(empty).toContain("No matching commands");

    const disabled = new Composer();
    disabled.replace("model");
    const phase = renderFrame(
      viewState({ screen: "agent", startup: false, palette: true, overlay: disabled }),
      session(),
      80,
      24,
      false,
      true,
    ).rows.join("\n");
    expect(phase).toContain("/model");
    expect(phase).toContain("Phase 9");

    const ascii = renderFrame(
      viewState({ screen: "agent", startup: false, palette: true, overlay: disabled }),
      session(),
      80,
      24,
      false,
      false,
    ).rows.join("\n");
    expect(ascii).toContain("Up/Down navigate | Enter select | Esc close");
  });

  it("shows notices and truncates a long workspace footer", async () => {
    const value = session();
    await value.submit("/status");
    const text = renderFrame(
      viewState({
        screen: "agent",
        startup: false,
        notice: "An operation is active.",
        branch: "feature/a-very-long-branch-name",
      }),
      value,
      60,
      18,
      false,
      true,
    ).rows.join("\n");
    expect(text).toContain("An operation is active.");

    const longWorkspace = renderFrame(
      viewState({ branch: "main" }),
      frameSession([], { workspace: `/${"deep/".repeat(40)}project` }),
      40,
      16,
      false,
      true,
    );
    expect(longWorkspace.rows).toHaveLength(16);
  });
});
