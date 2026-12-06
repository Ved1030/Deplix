import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";

export interface PythonContract {
  file: string;
  selected: Set<string>;
  excluded: Set<string>;
  closed: boolean;
}

function distribution(value: unknown) {
  if (typeof value !== "string") return;
  return /^([A-Za-z0-9][\w.-]*)(?:\[[\w.,-]+\])?(?:\s*(?:==|~=|>=|<=|!=|>|<)[\w.*+-]+(?:,(?:==|~=|>=|<=|!=|>|<)[\w.*+-]+)*)?$/u
    .exec(value.trim())?.[1]
    ?.toLowerCase()
    .replace(/[-_.]+/gu, "-");
}

function setupGroups(text: string) {
  const groups = new Map<string, string[]>([["", []]]);
  let section = "",
    group: string | undefined;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line || /^[#;]/u.test(line)) continue;
    if (line.startsWith("[")) {
      section = line;
      group = undefined;
      continue;
    }
    if (section !== "[options]" && section !== "[options.extras_require]") continue;
    if (!/^\s/u.test(raw)) {
      const pair = /^([\w.-]+)\s*=\s*(.*)$/u.exec(line);
      if (!pair) return;
      group = section === "[options]" ? (pair[1] === "install_requires" ? "" : undefined) : pair[1];
      if (group === undefined) continue;
      if (!groups.has(group)) groups.set(group, []);
      if (pair[2]) groups.get(group)!.push(pair[2]);
    } else if (group !== undefined) groups.get(group)!.push(line);
  }
  return groups;
}

export async function pythonContract(
  ctx: DiagnosticContext,
  root: string,
  command: unknown,
  deployment: string,
): Promise<PythonContract | undefined> {
  if (typeof command !== "string" || command.length > 512 || !/^[\w .,/=[\]<>!-]+$/u.test(command))
    return;
  const args = command.trim().split(/\s+/u);
  const selected = new Set<string>(),
    excluded = new Set<string>();
  const eligible = (file: string) =>
    ctx.includes(file) && ctx.owner(file) === ctx.owner(posix.join(root, "__worker__.py"));
  const add = (values: unknown, target: Set<string>) =>
    Array.isArray(values) &&
    values.every((value) => {
      const name = distribution(value);
      if (!name) return false;
      target.add(name);
      return true;
    });
  const pip = ["pip", "pip3"].includes(args[0] ?? "") && args[1] === "install";
  const closed = pip && args[2] === "--no-deps";
  const specs = args.slice(closed ? 3 : 2);
  if (pip && specs[0] === "-r" && specs.length === 2) {
    const file = literalPath(root, specs[1]);
    const done = new Set<string>();
    async function visit(path: string, active: Set<string>): Promise<boolean> {
      ctx.scan.cancellationToken.throwIfCancelled();
      if (!eligible(path) || active.has(path) || active.size >= 8 || done.size + active.size >= 32)
        return false;
      if (done.has(path)) return true;
      const content = await ctx.text(path);
      if (content === undefined) return false;
      for (const raw of content.split(/\r?\n/u)) {
        const line = raw.replace(/(?:^|\s)#.*$/u, "").trim();
        if (!line) continue;
        const include = /^(?:-r\s+|--requirement(?:=|\s+))([\w./-]+)$/u.exec(line);
        if (include) {
          const next = literalPath(posix.dirname(path), include[1]);
          if (!next || !(await visit(next, new Set([...active, path])))) return false;
        } else if (!add([line], selected)) return false;
      }
      done.add(path);
      return true;
    }
    if (file && (await visit(file, new Set()))) return { file, selected, excluded, closed };
    return;
  }
  if (pip && specs.length && !specs[0]?.startsWith(".")) {
    if (add(specs, selected)) return { file: deployment, selected, excluded, closed };
    return;
  }
  const projectSpec = specs.length === 1 && /^\.(?:\[([\w,-]+)\])?$/u.exec(specs[0]!);
  const poetry = /^poetry install (?:--only|--with) [\w,-]+$/u.test(command);
  const uv = /^uv sync (?:--no-dev|--group [\w-]+)$/u.test(command);
  if (!(pip && projectSpec) && !poetry && !uv) return;
  const file = posix.join(root, "pyproject.toml"),
    cfg = posix.join(root, "setup.cfg");
  if (!eligible(file)) return;
  const raw = record(ctx.parsed.toml.get(file));
  const metadata = record(raw["project"]);
  const extras = new Set(((projectSpec && projectSpec[1]) || "").split(",").filter(Boolean));
  const groups = new Map<string, unknown>();
  let manifest = file;
  if (poetry) {
    const conf = record(record(raw["tool"])["poetry"]);
    if (!conf["dependencies"]) return;
    groups.set("main", Object.keys(record(conf["dependencies"])));
    for (const [name, val] of Object.entries(record(conf["group"]))) {
      const group = record(val);
      groups.set(name, Object.keys(record(group["dependencies"])));
      if (args[2] === "--with" && group["optional"] !== true) extras.add(name);
    }
    for (const name of args[3]!.split(",")) extras.add(name);
    if (args[2] === "--with") extras.add("main");
  } else if (Object.keys(metadata).length) {
    if (metadata["dynamic"] !== undefined) return;
    groups.set("", metadata["dependencies"] ?? []);
    extras.add("");
    for (const [name, group] of Object.entries(record(metadata["optional-dependencies"])))
      groups.set(name, group);
    if (uv) {
      if (record(record(raw["tool"])["uv"])["default-groups"] !== undefined) return;
      for (const [name, group] of Object.entries(record(raw["dependency-groups"]))) {
        groups.set("group:" + name, group);
        if (args[2] === "--group" && (name === args[3] || name === "dev"))
          extras.add("group:" + name);
      }
      if (args[2] === "--group") extras.add("group:" + args[3]);
    }
  } else {
    if (!pip || !eligible(cfg) || ctx.entries.has(file) || !ctx.entries.has(cfg)) return;
    const text = await ctx.text(cfg);
    const parsed = text !== undefined && setupGroups(text);
    if (!parsed) return;
    manifest = cfg;
    extras.add("");
    for (const [name, group] of parsed) groups.set(name, group);
  }
  if ([...extras].some((name) => !groups.has(name))) return;
  for (const [name, values] of groups)
    if (!add(values, extras.has(name) ? selected : excluded)) return;
  return { file: manifest, selected, excluded, closed };
}
