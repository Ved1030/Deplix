import { PassThrough } from "node:stream";
import { setImmediate as nextFrame } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { runAgentTui, supportsTui } from "../../src/cli/tui/app.js";
import { Composer, Keyboard } from "../../src/cli/tui/input.js";
import { renderFrame, wrapCells, type ViewState } from "../../src/cli/tui/view.js";
import { AgentSession } from "../../src/agent/session.js";
import { createMockCliContext } from "../helpers/fixtures.js";

class TestInput extends PassThrough {
  isRaw = false;
  setRawMode(mode: boolean): void {
    this.isRaw = mode;
  }
}

class TestOutput extends PassThrough {
  columns = 80;
  rows = 24;
}

describe("TUI input", () => {
  it("handles split bracketed paste without submitting pasted lines", () => {
    const keyboard = new Keyboard();
    expect(keyboard.feed("\x1b[20")).toEqual([]);
    expect(keyboard.feed("0~first\r\nsecond")).toEqual([]);
    expect(keyboard.flushEscape()).toEqual([]);
    expect(keyboard.feed("\x1b[201~\r")).toEqual([
      { name: "paste", text: "first\nsecond" },
      { name: "enter" },
    ]);
    expect(keyboard.feed("\x1b")).toEqual([]);
    expect(keyboard.flushEscape()).toEqual([{ name: "escape" }]);
    expect(keyboard.feed("\x1b[99~\x03\x1b\r")).toEqual([{ name: "cancel" }, { name: "newline" }]);
    expect(keyboard.feed("\x1b[<64;10")).toEqual([]);
    expect(keyboard.feed(";5M\x1b[<65;11;6M\x1b[<0;11;6M")).toEqual([
      { name: "wheelup" },
      { name: "wheeldown" },
    ]);
  });

  it("edits complete graphemes and supports line navigation and deletion", () => {
    const composer = new Composer();
    composer.insert("a\u0301🌱x");
    composer.edit({ name: "left" });
    composer.edit({ name: "backspace" });
    expect(composer.text).toBe("a\u0301x");
    composer.edit({ name: "home" });
    composer.edit({ name: "delete" });
    expect(composer.text).toBe("x");
    composer.edit({ name: "end" });
    composer.edit({ name: "newline" });
    composer.insert("日本語");
    composer.edit({ name: "home" });
    composer.edit({ name: "right" });
    expect(composer.text).toBe("x\n日本語");
    expect(composer.cursor).toBe(3);
    composer.insert("a".repeat(20_000));
    expect(composer.text.length).toBe(16_384);
  });
});

describe("interactive terminal frames", () => {
  it("clears with the black background on transitions and resize, then restores the host screen", async () => {
    const input = new TestInput();
    const output = new TestOutput();
    const context = createMockCliContext();
    context.terminal.colorSupport = 3;
    const chunks: string[] = [];
    output.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
    const done = runAgentTui(context, input, output);
    try {
      await nextFrame();
      const clear = "\x1b[H\x1b[48;2;0;0;0;38;2;229;229;229m\x1b[2J";
      expect(chunks.join("")).toContain(clear);
      for (const keys of ["\r", "\r", "\x10"]) {
        chunks.length = 0;
        input.emit("data", keys);
        await nextFrame();
        expect(chunks.join("")).toContain(keys === "\x10" ? "\x1b[2K" : clear);
        chunks.length = 0;
        output.columns -= 6;
        output.rows -= 2;
        output.emit("resize");
        await nextFrame();
        expect(chunks.join("")).toContain(clear);
        expect(chunks.join("")).toContain(`\x1b[${output.rows};1H`);
        expect(chunks.join("").match(/v0\.1\.0/g)).toHaveLength(1);
      }
    } finally {
      input.emit("data", "\x03");
      await done;
    }
    expect(chunks.at(-1)).toBe(
      "\x1b[0m\x1b[?1000l\x1b[?1006l\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l\x1b[23;0t",
    );
    expect(input.isRaw).toBe(false);
  });
  it("draws a live session, palette, multiline composer and mode transition and restores streams", async () => {
    const input = new TestInput();
    const output = new TestOutput();
    const context = createMockCliContext();
    let printed = "";
    output.on("data", (chunk: Buffer) => {
      printed += chunk.toString();
    });
    const done = runAgentTui(context, input, output);
    try {
      async function send(keys: string) {
        input.emit("data", keys);
        await nextFrame();
      }
      await nextFrame();
      expect(input.isRaw).toBe(true);
      expect(printed).toContain("████");
      expect(printed).toContain("Select a workspace");
      await send("\r");
      expect(printed).toContain("Working mode");
      expect(printed).toContain("Detection & Basic Fix");
      await send("\r");
      expect(printed).toContain('Ask Deplix... "Scan my project"');
      expect(printed).toContain("Detection · Local Rule Engine");
      await send("/help\r");
      expect(printed).toContain("Older messages · PgUp to review");
      const wheelStart = printed.length;
      await send("\x1b[<64;20;8M".repeat(3));
      const wheelDraw = printed.slice(wheelStart);
      expect(wheelDraw).toContain("Older messages · PgDn for latest");
      expect(wheelDraw).not.toContain("v0.1.0");
      await send("\x1b[<65;20;8M".repeat(3));
      await send("\x1b[5~");
      expect(printed).toContain("List detected databases");
      await send("\x10");
      expect(printed).toContain("Commands");
      expect(printed).toContain("Refresh project intelligence");
      await send("diagnose");
      expect(printed).toContain("Run deployment diagnostics");
      await send("\r");
      expect(printed).toContain("planned for Phase 4");
      await send("\x14");
      expect(printed).toContain("Working mode");
      await send("\x1b[B");
      await send("\r");
      expect(printed).toContain("Advanced AI Agent");
      expect(printed).toContain("Provider not connected");
      await send("\x1b[200~first line\nsecond line\x1b[201~");
      expect(printed).toContain("first line");
      expect(printed).toContain("second line");
      output.columns = 60;
      output.rows = 12;
      output.emit("resize");
      await nextFrame();
      await send("\x1b[5~\x1b[6~\x0c");
    } finally {
      input.emit("data", "\x03");
      await done;
    }
    expect(input.isRaw).toBe(false);
    expect(input.listenerCount("data")).toBe(0);
    expect(output.listenerCount("resize")).toBe(0);
    expect(printed.split("\x1b]0;deplix\x07")).toHaveLength(2);
    expect(printed.split("\x1b[?1049h")).toHaveLength(2);
    expect(printed).not.toMatch(/[\r\n]/);
  });

  it("restores raw mode, mouse and title on stream closure, cancellation and errors", async () => {
    for (const cause of ["end", "cancel", "error"] as const) {
      const input = new TestInput();
      const output = new TestOutput();
      const context = createMockCliContext();
      const chunks: string[] = [];
      output.on("data", (chunk: Buffer) => chunks.push(chunk.toString()));
      const done = runAgentTui(context, input, output);
      if (cause === "end") input.emit("end");
      else if (cause === "cancel") context.cancellationToken.cancel();
      else input.emit("error", new Error("input failed"));
      if (cause === "error") await expect(done).rejects.toThrow("input failed");
      else await done;
      expect(input.isRaw).toBe(false);
      expect(input.listenerCount("error")).toBe(0);
      expect(chunks.at(-1)).toContain("\x1b[?1000l\x1b[?1006l");
      expect(chunks.at(-1)).toContain("\x1b[?1049l\x1b[23;0t");
    }
  });

  it.each([60, 80, 100, 120, 160])(
    "keeps the composer visible and history scrollable at %i columns",
    async (width) => {
      const session = new AgentSession(createMockCliContext(), () => undefined);
      for (let index = 0; index < 8; index++) await session.submit("/help");
      const state: ViewState = {
        screen: "agent",
        startup: false,
        choice: 0,
        palette: false,
        viewStart: 0,
        notice: "",
        composer: new Composer(),
        overlay: new Composer(),
        branch: undefined,
      };
      state.composer.replace("日本語\nnext request");
      const frame = renderFrame(state, session, width, 12, false, false);
      expect(frame.rows).toHaveLength(12);
      expect(frame.rows.join("\n")).toContain("Older messages");
      expect(frame.rows.join("\n")).toContain("next request");
      expect(frame.viewStart).toBe(0);
      expect(frame.latestStart).toBeGreaterThan(0);
      expect(frame.cursorColumn).toBeLessThan(width);
      expect(wrapCells("界界x", 4)).toEqual(["界界", "x"]);
    },
  );

  it("requires two actual interactive streams outside CI and dumb terminals", () => {
    const tty = {
      isTTY: true,
      setRawMode(mode: boolean) {
        return process.stdin.setRawMode(mode);
      },
    };
    const terminal = { isTTY: true, isCI: false, term: "xterm" };
    expect(supportsTui(terminal, tty)).toBe(true);
    expect(supportsTui({ ...terminal, isCI: true }, tty)).toBe(false);
    expect(supportsTui({ ...terminal, term: "dumb" }, tty)).toBe(false);
    expect(supportsTui(terminal, { ...tty, isTTY: false })).toBe(false);
    expect(supportsTui({ ...terminal, isTTY: false }, tty)).toBe(false);
  });
});
