import { posix } from "node:path";
import type { DiagnosticContext } from "./context.js";
import { pythonTokens } from "./environment-source.js";

const mapped: Readonly<Record<string, string[]>> = {
  pdf2docx: ["pdf2docx"],
  rembg: ["rembg"],
  PIL: ["pillow"],
  yaml: ["pyyaml"],
  bs4: ["beautifulsoup4"],
  cv2: [
    "opencv-python",
    "opencv-python-headless",
    "opencv-contrib-python",
    "opencv-contrib-python-headless",
  ],
  requests: ["requests"],
  flask: ["flask"],
  fastapi: ["fastapi"],
  pypdf: ["pypdf"],
  openpyxl: ["openpyxl"],
};
const standard = new Set(
  "abc argparse asyncio base64 calendar collections concurrent contextlib copy csv dataclasses datetime decimal enum functools glob gzip hashlib heapq html http importlib inspect io itertools json logging math multiprocessing operator os pathlib pickle platform pprint queue random re shutil signal socket sqlite3 statistics string subprocess sys tempfile threading time traceback types typing unittest urllib uuid warnings xml zipfile __future__".split(
    " ",
  ),
);
interface Reference {
  module: string;
  member?: string;
  optional?: boolean;
}
function references(text: string) {
  const lines = text.split(/\r?\n/u);
  const rows = new Map<number, string[]>();
  for (const { line, token } of pythonTokens(text)) {
    const row = rows.get(line) ?? [];
    row.push(token);
    rows.set(line, row);
  }
  const imports: Reference[] = [];
  let incomplete = false;
  for (const [line, row] of rows) {
    const [first] = row;
    if (row.includes("__import__") || row.includes("import_module")) incomplete = true;
    if (first !== "import" && first !== "from") {
      if (row.includes("import")) incomplete = true;
      continue;
    }
    const optional = /^\s/u.test(lines[line - 1]!);
    if (optional) incomplete = true;
    if (row.some((x) => [";", "\\", "(", ")", "*"].includes(x))) {
      incomplete = true;
      continue;
    }
    const raw = row.join(" ");
    const match = /^from ((?:\w+|\.)(?: (?:\w+|\.))*) import (.+)$/u.exec(raw);
    if (first === "from" && !match) {
      incomplete = true;
      continue;
    }
    for (const item of (match?.[2] ?? raw.slice(7)).split(" , ")) {
      const name = item.split(" as ")[0]!.replaceAll(" . ", ".");
      if (!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/u.test(name)) {
        incomplete = true;
        continue;
      }
      if (match) imports.push({ optional, module: match[1]!.replaceAll(" ", ""), member: name });
      else imports.push({ optional, module: name });
    }
  }
  return { imports, incomplete };
}
const cache = new WeakMap<DiagnosticContext, Map<string, ReturnType<typeof references>>>();
export async function reachablePython(
  ctx: DiagnosticContext,
  entry: string,
  edge: (from: string, to: string) => void,
) {
  const parsed = cache.get(ctx) ?? new Map<string, ReturnType<typeof references>>();
  cache.set(ctx, parsed);
  const required: { file: string; name: string; distributions: string[]; optional: boolean }[] = [];
  const base = posix.dirname(entry),
    pending = [entry],
    visited = new Set<string>();
  let incomplete = false;
  function enqueue(from: string, file: string) {
    if (!ctx.includes(file) || ctx.owner(file) !== ctx.owner(entry)) {
      incomplete = true;
      return;
    }
    edge(from, file);
    if (!visited.has(file) && !pending.includes(file)) pending.push(file);
  }
  while (pending.length && visited.size < 32) {
    ctx.scan.cancellationToken.throwIfCancelled();
    const file = pending.shift()!;
    visited.add(file);
    const text = await ctx.text(file, file === entry);
    if (text === undefined) {
      incomplete = true;
      continue;
    }
    const row = parsed.get(file) ?? references(text);
    parsed.set(file, row);
    // A standalone script consisting solely of an optional import explicitly handles its absence.
    // An imported package can still expose a conditional API to its caller.
    const handlesMissing =
      file === entry &&
      /^try:\r?\n +import [A-Za-z_]\w*\r?\nexcept ImportError:\r?\n +pass\s*$/u.test(text);
    incomplete ||= row.incomplete && !handlesMissing;
    for (const { module, member, optional } of row.imports) {
      const dots = module.match(/^\.+/u)?.[0].length ?? 0;
      let parent = dots ? posix.dirname(file) : base;
      if (dots && (parent === base || file === entry)) {
        incomplete = true;
        continue;
      }
      for (let i = 1; i < dots; i++) parent = posix.dirname(parent);
      if (dots && (parent === base || posix.relative(base, parent).startsWith(".."))) {
        incomplete = true;
        continue;
      }
      const parts = module.slice(dots).split(".").filter(Boolean);
      const top = parts[0];
      if (
        !dots &&
        top &&
        !ctx.entries.has(posix.join(base, top)) &&
        !ctx.entries.has(posix.join(base, top + ".py"))
      ) {
        if (Object.hasOwn(mapped, top))
          required.push({ file, name: top, optional: !!optional, distributions: mapped[top]! });
        else if (!standard.has(top)) incomplete = true;
        continue;
      }
      if (optional) continue;
      let directory = true;
      for (const part of parts) {
        if (!directory) {
          incomplete = true;
          break;
        }
        parent = posix.join(parent, part);
        const script = parent + ".py",
          init = posix.join(parent, "__init__.py");
        directory = ctx.entries.get(parent)?.isDirectory === true;
        if (directory && ctx.entries.has(script)) {
          incomplete = true;
          break;
        }
        if (!directory) {
          if (ctx.entries.has(script)) enqueue(file, script);
          else incomplete = true;
        } else if (ctx.entries.has(init)) enqueue(file, init);
      }
      if (directory && member) {
        const path = posix.join(parent, member);
        if (ctx.entries.has(path + ".py")) enqueue(file, path + ".py");
        else if (ctx.entries.has(posix.join(path, "__init__.py")))
          enqueue(file, posix.join(path, "__init__.py"));
        else if (!ctx.entries.has(posix.join(parent, "__init__.py"))) incomplete = true;
      }
    }
  }
  return { required, incomplete: incomplete || pending.length > 0 };
}
