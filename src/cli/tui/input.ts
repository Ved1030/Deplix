import { MAX_INPUT } from "../../agent/session.js";

export const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export type Key =
  | { name: "text" | "paste"; text: string }
  | {
      name:
        | "enter"
        | "newline"
        | "escape"
        | "left"
        | "right"
        | "up"
        | "down"
        | "home"
        | "end"
        | "delete"
        | "backspace"
        | "pageup"
        | "pagedown"
        | "wheelup"
        | "wheeldown"
        | "palette"
        | "mode"
        | "cancel"
        | "refresh"
        | "tab";
    };

const codes: Readonly<Record<string, Key["name"]>> = {
  "\x1b[A": "up",
  "\x1b[B": "down",
  "\x1b[C": "right",
  "\x1b[D": "left",
  "\x1b[H": "home",
  "\x1b[F": "end",
  "\x1bOH": "home",
  "\x1bOF": "end",
  "\x1b[1~": "home",
  "\x1b[4~": "end",
  "\x1b[3~": "delete",
  "\x1b[5~": "pageup",
  "\x1b[6~": "pagedown",
  "\x1b\r": "newline",
  "\x1b\n": "newline",
  "\r": "enter",
  "\n": "newline",
  "\t": "tab",
  "\x7f": "backspace",
  "\b": "backspace",
  "\x10": "palette",
  "\x14": "mode",
  "\x03": "cancel",
  "\x0c": "refresh",
};
const sequences = Object.keys(codes).filter((code) => code.startsWith("\x1b"));
const pasteStart = "\x1b[200~";
const pasteEnd = "\x1b[201~";

export class Keyboard {
  private buffer = "";
  private paste: string | undefined;

  feed(chunk: string): Key[] {
    this.buffer += chunk;
    const keys: Key[] = [];
    while (this.buffer) {
      if (this.paste !== undefined) {
        const end = this.buffer.indexOf(pasteEnd);
        if (end < 0) {
          const keep = Math.min(this.buffer.length, pasteEnd.length - 1);
          this.paste = (this.paste + this.buffer.slice(0, this.buffer.length - keep)).slice(
            0,
            MAX_INPUT,
          );
          this.buffer = this.buffer.slice(this.buffer.length - keep);
          break;
        }
        const text = (this.paste + this.buffer.slice(0, end)).slice(0, MAX_INPUT);
        keys.push({ name: "paste", text: text.replace(/\r\n?/g, "\n") });
        this.paste = undefined;
        this.buffer = this.buffer.slice(end + pasteEnd.length);
        continue;
      }
      if (this.buffer.startsWith(pasteStart)) {
        this.paste = "";
        this.buffer = this.buffer.slice(pasteStart.length);
        continue;
      }
      const code = this.buffer.startsWith("\x1b")
        ? sequences.find((value) => this.buffer.startsWith(value))
        : this.buffer[0];
      if (code) {
        const name = codes[code];
        if (name && name !== "text" && name !== "paste") {
          keys.push({ name });
          this.buffer = this.buffer.slice(code.length);
          if (code === "\r" && this.buffer.startsWith("\n")) this.buffer = this.buffer.slice(1);
          continue;
        }
      }
      if (this.buffer.startsWith("\x1b")) {
        if (this.buffer.startsWith("\x1b[<")) {
          const payload = this.buffer.slice(3);
          const mouse = /^(\d+);\d+;\d+([Mm])/u.exec(payload);
          if (mouse) {
            const button = Number(mouse[1]) & ~28;
            if (mouse[2] === "M" && (button === 64 || button === 65)) {
              keys.push({ name: button === 64 ? "wheelup" : "wheeldown" });
            }
            this.buffer = payload.slice(mouse[0].length);
            continue;
          }
          if (/^[\d;]{0,24}$/u.test(payload)) break;
        }
        if (
          pasteStart.startsWith(this.buffer) ||
          sequences.some((seq) => seq.startsWith(this.buffer))
        )
          break;
        // Ignore unknown terminal replies and key sequences.
        const ansi = /^(?:\[[0-?]*[ -/]*[@-~]|O.)/u.exec(this.buffer.slice(1));
        this.buffer = this.buffer.slice(1 + (ansi?.[0].length ?? 0));
        if (!ansi) keys.push({ name: "escape" });
        continue;
      }
      const plain = /^\P{Cc}+/u.exec(this.buffer)?.[0];
      if (plain) keys.push({ name: "text", text: plain });
      this.buffer = this.buffer.slice(plain?.length ?? 1);
    }
    return keys;
  }

  flushEscape(): Key[] {
    if (this.paste !== undefined || !this.buffer.startsWith("\x1b")) return [];
    this.buffer = "";
    return [{ name: "escape" }];
  }
}

export class Composer {
  text = "";
  cursor = 0;

  replace(text: string): void {
    this.text = text.slice(0, MAX_INPUT);
    this.cursor = this.text.length;
  }

  insert(text: string): void {
    const prefix = this.text.slice(0, this.cursor);
    const suffix = this.text.slice(this.cursor);
    const safe = text.replace(/[^\P{Cc}\n]/gu, "");
    const available = MAX_INPUT - this.text.length;
    let added = safe.slice(0, available);
    if (/[\uD800-\uDBFF]$/u.test(added)) added = added.slice(0, -1);
    this.text = prefix + added + suffix;
    this.cursor += added.length;
  }

  edit(key: Key): boolean {
    switch (key.name) {
      case "text":
      case "paste":
        this.insert(key.text);
        return true;
      case "newline":
        this.insert("\n");
        return true;
      case "home":
        this.cursor = this.text.slice(0, this.cursor).lastIndexOf("\n") + 1;
        return true;
      case "end": {
        const end = this.text.indexOf("\n", this.cursor);
        this.cursor = end < 0 ? this.text.length : end;
        return true;
      }
      case "backspace":
      case "delete":
      case "left":
      case "right": {
        const segments = graphemes.segment(this.text);
        const previous = segments.containing(this.cursor - 1)?.index ?? 0;
        const current = segments.containing(this.cursor);
        const next = current ? current.index + current.segment.length : this.text.length;
        if (key.name === "left") this.cursor = previous;
        else if (key.name === "right") this.cursor = next;
        else {
          const start = key.name === "backspace" ? previous : this.cursor;
          const end = key.name === "backspace" ? this.cursor : next;
          this.text = this.text.slice(0, start) + this.text.slice(end);
          this.cursor = start;
        }
        return true;
      }
      default:
        return false;
    }
  }
}
