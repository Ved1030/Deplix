import { stdin, stdout } from "node:process";
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import type { ReadStream } from "node:tty";
import { searchCommands } from "../../agent/commands.js";
import { AgentSession } from "../../agent/session.js";
import type { CliContext } from "../context.js";
import { withoutTerminalLogs } from "../../logging/index.js";
import { truncateCells } from "./cells.js";
import { detectGitBranch } from "./git.js";
import { Composer, Keyboard, type Key } from "./input.js";
import { renderFrame, type Screen, type ViewState } from "./view.js";

// Save the host title where supported and use SGR mouse reports for wheel input.
const enterScreen =
  "\x1b[22;0t\x1b]0;deplix\x07\x1b[?1049h\x1b[?7l\x1b[?2004h\x1b[?1006h\x1b[?1000h";
const leaveScreen =
  "\x1b[0m\x1b[?1000l\x1b[?1006l\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l\x1b[23;0t";

export function supportsTui(
  terminal: Pick<CliContext["terminal"], "isTTY" | "isCI" | "term">,
  input: Pick<ReadStream, "isTTY" | "setRawMode"> = stdin,
): boolean {
  return (
    terminal.isTTY &&
    !terminal.isCI &&
    terminal.term !== "dumb" &&
    input.isTTY === true &&
    typeof input.setRawMode === "function"
  );
}

export async function runAgentTui(
  context: CliContext,
  input: Pick<Readable, "readableFlowing" | "on" | "once" | "off" | "resume" | "pause"> & {
    isRaw: boolean;
    setRawMode(mode: boolean): void;
  } = stdin,
  output: Pick<Writable, "on" | "once" | "off" | "write"> & {
    columns?: number;
    rows?: number;
  } = stdout,
): Promise<void> {
  const keyboard = new Keyboard();
  const decoder = new StringDecoder("utf8");
  const state: ViewState = {
    screen: "welcome",
    startup: true,
    choice: 0,
    palette: false,
    viewStart: undefined,
    notice: "",
    composer: new Composer(),
    overlay: new Composer(),
    branch: undefined,
  };
  const session = new AgentSession(context, scheduleRender);
  const wasRaw = input.isRaw;
  const wasFlowing = input.readableFlowing;
  const color = context.config.logging.color && !context.terminal.noColor;
  const colorSupport = color ? context.terminal.colorSupport : 0;
  let previous: ReturnType<typeof renderFrame> | undefined;
  let renderJob: NodeJS.Immediate | undefined;
  let escapeTimer: NodeJS.Timeout | undefined;
  let running: Promise<unknown> | undefined;
  let historyIndex: number | undefined;
  let draft = "";
  let closed = false;
  let failure: unknown;
  let stopped: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    stopped = resolve;
  });

  function scheduleRender() {
    if (closed || renderJob) return;
    renderJob = setImmediate(() => {
      renderJob = undefined;
      try {
        const columns = Math.max(1, output.columns || 80);
        const rows = Math.max(1, output.rows || 24);
        const frame = renderFrame(
          state,
          session,
          columns,
          rows,
          color,
          context.terminal.unicodeSupport,
          colorSupport,
        );
        let next = "";
        const base = frame.baseStyle;
        if (!previous || previous.baseStyle !== base) next += `\x1b[H${base}\x1b[2J`;
        for (const [index, row] of frame.rows.slice(0, rows).entries()) {
          if (previous?.rows[index] !== row || previous.rows.length !== frame.rows.length) {
            const line = truncateCells(row.replace(/[\r\n]/g, " "), columns - 1, false);
            next += `\x1b[${index + 1};1H${base}\x1b[2K${line.replaceAll("\x1b[0m", `\x1b[0m${base}`)}`;
          }
        }
        const cursor = `\x1b[${Math.min(frame.cursorRow, rows)};${Math.min(frame.cursorColumn, columns)}H`;
        if (
          next ||
          previous?.cursorRow !== frame.cursorRow ||
          previous?.cursorColumn !== frame.cursorColumn
        ) {
          const visible = state.screen === "agent" || state.screen === "workspace";
          output.write(
            next ? `\x1b[?25l${next}\x1b[0m${cursor}${visible ? "\x1b[?25h" : ""}` : cursor,
          );
        }
        previous = frame;
      } catch (error) {
        failure = error;
        stop();
      }
    });
  }

  function stop() {
    if (closed) return;
    closed = true;
    session.close();
    stopped();
  }

  function screen(next: Screen) {
    state.screen = next;
    state.palette = false;
    state.choice = next === "mode" && session.mode === "ai" ? 1 : 0;
    state.overlay.replace("");
    state.notice = "";
    previous = undefined;
  }

  function refreshBranch() {
    const workspace = session.workspace;
    state.branch = undefined;
    void detectGitBranch(workspace).then((branch) => {
      if (closed || workspace !== session.workspace) return;
      state.branch = branch;
      scheduleRender();
    });
  }

  function run(operation: Promise<unknown>) {
    running = operation
      .catch((error: unknown) => {
        failure = error;
        stop();
      })
      .finally(() => {
        running = undefined;
        scheduleRender();
      });
  }

  function submit() {
    if (running) {
      state.notice = "An operation is active.";
      return;
    }
    const text = state.composer.text;
    if (!text.trim()) return;
    state.composer.replace("");
    historyIndex = undefined;
    state.viewStart = undefined;
    run(
      withoutTerminalLogs(() => session.submit(text)).then((overlay) => {
        refreshBranch();
        if (overlay === "exit") stop();
        else if (overlay) screen(overlay);
      }),
    );
  }

  function keypress(key: Key) {
    if (closed) return;
    state.notice = "";
    if (key.name === "cancel") {
      if (!session.cancel()) stop();
    } else if (key.name === "refresh") {
      previous = undefined;
    } else if (key.name === "escape") {
      if (state.palette) screen("agent");
      else if (state.screen === "workspace" || state.screen === "mode")
        screen(state.startup ? "welcome" : "agent");
      else if (state.screen === "agent" && !session.cancel()) state.composer.replace("");
    } else if (state.screen === "welcome" || state.screen === "mode") {
      const limit = state.screen === "welcome" ? 3 : 2;
      if (key.name === "up" || key.name === "down")
        state.choice = (state.choice + limit + (key.name === "up" ? -1 : 1)) % limit;
      if (key.name === "enter") {
        if (state.screen === "mode") {
          if (session.setMode(state.choice === 0 ? "local" : "ai")) {
            if (state.startup) session.resetConversation();
            state.startup = false;
            screen("agent");
          }
        } else if (state.choice === 2) stop();
        else screen(state.choice === 1 ? "workspace" : "mode");
      }
    } else if (state.screen === "workspace") {
      if (!running && key.name === "enter" && state.overlay.text.trim()) {
        run(
          withoutTerminalLogs(() => session.changeWorkspace(state.overlay.text)).then((changed) => {
            if (changed) {
              state.viewStart = undefined;
              refreshBranch();
              screen(state.startup ? "mode" : "agent");
            } else {
              const last = session.messages.at(-1);
              state.notice = last && "text" in last ? last.text : "Workspace could not be opened.";
            }
          }),
        );
      } else if (!running) state.overlay.edit(key);
    } else if (key.name === "mode") {
      if (!running) screen("mode");
      else state.notice = "Wait for the active operation before switching modes.";
    } else if (key.name === "palette") {
      if (state.palette) screen("agent");
      else openPalette("");
    } else if (state.palette) {
      const matches = searchCommands(state.overlay.text);
      if (key.name === "up" || key.name === "down") {
        state.choice = Math.max(
          0,
          Math.min(matches.length - 1, state.choice + (key.name === "up" ? -1 : 1)),
        );
      } else if (key.name === "enter" || key.name === "tab") {
        const selected = matches[state.choice];
        if (selected && "phase" in selected) {
          screen("agent");
          state.notice = `/${selected.name} is planned for Phase ${selected.phase}.`;
        } else if (selected) {
          screen("agent");
          state.composer.replace(
            `/${selected.name}${"argument" in selected && key.name === "tab" ? " " : ""}`,
          );
          if (key.name === "enter") submit();
        }
      } else if (state.overlay.edit(key)) {
        const match = /^\/([a-z-]+)\s/i.exec(state.overlay.text);
        if (match && searchCommands(match[1] ?? "").some((command) => command.name === match[1])) {
          state.composer.replace(state.overlay.text);
          screen("agent");
        } else state.choice = 0;
      }
    } else if (
      key.name === "pageup" ||
      key.name === "pagedown" ||
      key.name === "wheelup" ||
      key.name === "wheeldown"
    ) {
      if (previous) {
        const wheel = key.name === "wheelup" || key.name === "wheeldown";
        const delta = wheel ? 3 : Math.max(1, previous.pageSize - 2);
        const up = key.name === "pageup" || key.name === "wheelup";
        const next = Math.max(0, (state.viewStart ?? previous.latestStart) + (up ? -delta : delta));
        state.viewStart = next >= previous.latestStart ? undefined : next;
      }
    } else if (key.name === "up" || key.name === "down") {
      const history = session.inputHistory;
      if (historyIndex === undefined) draft = state.composer.text;
      const next = Math.min(
        history.length,
        Math.max(0, (historyIndex ?? history.length) + (key.name === "up" ? -1 : 1)),
      );
      historyIndex = next === history.length ? undefined : next;
      state.composer.replace(history[next] ?? draft);
    } else if (key.name === "enter") submit();
    else if (key.name === "tab" && state.composer.text.startsWith("/"))
      openPalette(state.composer.text);
    else if (
      state.composer.edit(key) &&
      key.name === "text" &&
      /^\/[a-z-]*$/i.test(state.composer.text)
    ) {
      openPalette(state.composer.text);
    }
    scheduleRender();
  }

  function openPalette(query: string) {
    state.palette = true;
    state.choice = 0;
    state.overlay.replace(query);
  }

  function onData(chunk: Buffer | string) {
    clearTimeout(escapeTimer);
    for (const key of keyboard.feed(typeof chunk === "string" ? chunk : decoder.write(chunk)))
      keypress(key);
    escapeTimer = setTimeout(() => {
      for (const key of keyboard.flushEscape()) keypress(key);
    }, 40);
  }

  function onError(error: Error) {
    failure = error;
    stop();
  }

  function onResize() {
    previous = undefined;
    scheduleRender();
  }

  const unsubscribe = context.cancellationToken.onCancellation(stop);
  const originalProcessTitle = process.title;
  const setProcessTitle = input === stdin && process.platform !== "win32";
  let entered = false;
  try {
    if (closed) return;
    input.setRawMode(true);
    entered = true;
    if (setProcessTitle) process.title = "deplix";
    output.write(enterScreen);
    input.on("data", onData);
    input.once("end", stop);
    input.once("close", stop);
    input.once("error", onError);
    output.on("resize", onResize);
    output.once("error", onError);
    input.resume();
    refreshBranch();
    scheduleRender();
    await done;
  } finally {
    unsubscribe();
    clearImmediate(renderJob);
    clearTimeout(escapeTimer);
    input.off("data", onData);
    input.off("end", stop);
    input.off("close", stop);
    input.off("error", onError);
    output.off("resize", onResize);
    output.off("error", onError);
    try {
      if (entered) input.setRawMode(wasRaw);
    } finally {
      if (!wasFlowing) {
        input.pause();
        if (input === stdin) stdin.unref();
      }
      if (entered) {
        if (setProcessTitle) process.title = originalProcessTitle;
        await new Promise<void>((resolve) => output.write(leaveScreen, () => resolve()));
      }
    }
    await running;
  }
  if (failure) throw failure;
}
