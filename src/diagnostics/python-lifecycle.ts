import { posix } from "node:path";
import { literalPath, record } from "./context.js";
import { assessment, expandScript, lifecycleEdge, startupTargets } from "./lifecycle.js";
import { pythonTokens } from "./environment-source.js";
import { explicitPythonImports } from "./python-installation.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const servers = new Set(["gunicorn", "uvicorn"]);

function launchTarget(root: string, tokens: string[]) {
  const [tool, first] = tokens;
  if (!tool || !first) return;
  if (servers.has(tool)) {
    const flag = tool === "gunicorn" ? "--chdir" : "--app-dir";
    let base = root;
    let entry: string | undefined;
    let factory = false;
    for (let i = 1; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token === flag && !entry) {
        const dir = literalPath(root, tokens[++i]);
        if (!dir) return;
        base = dir;
      } else if (token === "--factory" && tool === "uvicorn") factory = true;
      else if (["--bind", "-b", "--host", "--port", "--workers", "-w"].includes(token)) {
        if (!tokens[++i]) return;
      } else if (!entry && /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*:[A-Za-z_]\w*(?:\(\))?$/u.test(token))
        entry = token;
      else return;
    }
    if (!entry) return;
    const [name, symbol] = entry.split(":");
    return {
      base,
      module: name!.replaceAll(".", "/"),
      symbol: symbol!.replace(/\(\)$/u, ""),
      factory: factory || symbol!.endsWith("()"),
      tool,
    };
  }
  if (!/^python(?:3(?:\.\d+)?)?$/u.test(tool)) return;
  if (
    first === "-m" &&
    tokens[2] &&
    /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/u.test(tokens[2]) &&
    ![
      "pip",
      "pytest",
      "build",
      "uvicorn",
      "gunicorn",
      "http.server",
      "compileall",
      "venv",
      "unittest",
      "unittest.mock",
    ].includes(tokens[2])
  )
    return { base: root, module: tokens[2].replaceAll(".", "/"), tool };
  if (/^(?:\.\/)?[\w./-]+\.py$/u.test(first)) {
    const path = literalPath(root, first);
    if (path) return { base: root, path, tool };
  }
}

function topLevelSymbols(text: string) {
  const lines = text.split(/\r?\n/u);
  const tokens = pythonTokens(text);
  const rows = new Map<number, string[]>();
  for (const { line, token } of tokens) {
    if (!/^\S/u.test(lines[line - 1] ?? "")) continue;
    const row = rows.get(line) ?? [];
    row.push(token);
    rows.set(line, row);
  }
  const exported = new Map<string, string>();
  let ambiguous = false;
  for (const row of rows.values()) {
    const [a, b, c, d] = row;
    if (a === "def" && b) exported.set(b, "function");
    else if (a === "async" && b === "def" && c) exported.set(c, "function");
    else if (a === "class" && b) exported.set(b, "class");
    else if (b === "=" && a && c) exported.set(a, c);
    else if (a === "from" || a === "import") {
      for (let i = 0; i < row.length; i++)
        if (row[i] === "as" && row[i + 1]) exported.set(row[i + 1]!, "import");
      const at = row.indexOf("import");
      if (row[at + 1] === "*") ambiguous = true;
      else if (row[at + 1]) exported.set(row[at + 1]!, "import");
    } else if (["if", "try", "for", "while", "with", "match", "@"].includes(a ?? ""))
      ambiguous = true;
    if (a === "from" && b === "django" && d === "import") ambiguous = true;
  }
  return { exported, ambiguous: ambiguous || exported.has("__getattr__") };
}

export const pythonStartup: DiagnosticRule = {
  id: "APP-003",
  category: "configuration",
  title: "Python startup target contradicts the selected application",
  description:
    "Resolve supported literal Python application entry points relative to an established project directory.",
  technologies: ["Python", "Docker", "Gunicorn", "Uvicorn", "Flask", "FastAPI", "Django"],
  severity: "warning",
  impact: "The declared startup command may fail to import or execute its configured target.",
  recommendation:
    "Align the selected working directory, module and exported callable with the inspected application.",
  verification:
    "Inspect the declared entry point and runtime search path without importing or running the application.",
  applies: (ctx) =>
    ctx.parsed.dockerfile.size > 0 ||
    ctx.compose.size > 0 ||
    [...ctx.entries.keys()].some((f) =>
      /(?:^|\/)(?:Procfile|pyproject\.toml|render\.ya?ml|railway\.json|nixpacks\.toml)$/u.test(f),
    ),
  async evaluate(ctx) {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const launch of await startupTargets(ctx)) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const manifest = posix.join(launch.root, "package.json");
      const tokens = expandScript(
        launch.command,
        record(record(ctx.parsed.json.get(manifest))["scripts"]),
      );
      if (!tokens) {
        if (/\b(?:python3?|gunicorn|uvicorn)\b/u.test(String(launch.command))) incomplete = true;
        continue;
      }
      const entry = launchTarget(launch.root, tokens);
      if (!entry) {
        if (servers.has(tokens[0] ?? "")) incomplete = true;
        continue;
      }
      // Docker already models literal script copies. Keep the module rule distinct.
      if (entry.path && (launch.slot === "docker" || launch.slot === "compose")) continue;
      const candidates = entry.path
        ? [entry.path]
        : [
            posix.join(entry.base, entry.module! + ".py"),
            posix.join(entry.base, entry.module!, entry.symbol ? "__init__.py" : "__main__.py"),
          ];
      const found = candidates.filter((path) => ctx.entries.get(path)?.isDirectory === false);
      if (found.length > 1) {
        incomplete = true;
        continue;
      }
      const path = found[0] ?? candidates[0]!;
      const observation: Observation = {
        file: launch.file,
        key: launch.slot + ":python",
        potential: true,
        ...(launch.service ? { service: launch.service } : {}),
        detail:
          "The literal Python startup target is missing from the inspected application directory.",
      };
      if (!found.length) {
        if (!ctx.entries.has(entry.base) && entry.base !== ".")
          observation.detail = "The declared Python startup working directory is missing.";
        lifecycleEdge(ctx, launch.file, launch.slot, path, "startup-entry", "contradictory");
        observations.push(observation);
        continue;
      }
      if (
        !ctx.includes(path) ||
        (ctx.owner(path) !== ctx.owner(launch.file) && !path.startsWith(launch.root + "/"))
      ) {
        incomplete = true;
        continue;
      }
      lifecycleEdge(ctx, launch.file, launch.slot, path, "startup-entry", "resolved");
      if (!entry.symbol) continue;
      const text = await ctx.text(path);
      if (text === undefined) {
        incomplete = true;
        continue;
      }
      const { exported, ambiguous } = topLevelSymbols(text);
      const binding = exported.get(entry.symbol);
      if (!binding && ambiguous) {
        incomplete = true;
        continue;
      }
      if (!binding || (entry.factory && binding !== "function" && binding !== "import")) {
        observations.push({
          ...observation,
          detail: binding
            ? "The startup factory selector resolves to a declaration outside the supported callable forms."
            : "The selected Python module does not declare the configured startup object.",
          evidence: [{ file: path, detail: "This is the selected application module." }],
        });
      } else if (
        (entry.tool === "gunicorn" && binding === "FastAPI") ||
        (entry.tool === "uvicorn" && binding === "Flask")
      ) {
        observations.push({
          ...observation,
          detail:
            "The declared Python runner and recognizable framework application use different server interfaces.",
          evidence: [
            {
              file: path,
              detail: "The module declares a recognizable framework application object.",
            },
          ],
        });
      }
    }
    return assessment(observations, incomplete);
  },
};

function requirement(value: string) {
  return /^[A-Za-z\d][\w.-]*(?:\[[\w.,-]+\])?(?:\s*(?:~=|==|!=|>=|<=|>|<)\s*[\w.*+-]+(?:\s*,\s*(?:~=|==|!=|>=|<=|>|<)\s*[\w.*+-]+)*)?$/u.test(
    value,
  );
}

export const pythonDependencies: DiagnosticRule = {
  id: "DEP-009",
  category: "dependencies",
  title: "Python dependency declaration cannot be resolved",
  description: "Check bounded literal requirements includes and PEP 621 dependency declarations.",
  technologies: ["Python", "pip", "Poetry", "uv"],
  severity: "warning",
  impact: "The declared dependency installation may omit requirements or reject the input.",
  recommendation:
    "Correct the requirements include or declare a supported Python dependency string.",
  applies: (ctx) =>
    ctx.parsed.toml.size > 0 ||
    [...ctx.entries.keys()].some((f) =>
      [
        "requirements.txt",
        "setup.cfg",
        "render.yaml",
        "render.yml",
        "vercel.json",
        "railway.json",
      ].includes(posix.basename(f)),
    ),
  async evaluate(ctx) {
    const observations: Observation[] = [];
    let incomplete = false;
    const roots = [...ctx.entries.keys()].filter(
      (f) => posix.basename(f) === "requirements.txt" && ctx.includes(f),
    );
    const seen = new Set<string>();
    async function visit(file: string, chain: ReadonlySet<string>) {
      if (chain.size >= 8 || chain.has(file) || seen.size >= 48) {
        incomplete = true;
        return;
      }
      if (seen.has(file)) return;
      seen.add(file);
      ctx.scan.cancellationToken.throwIfCancelled();
      const text = await ctx.text(file);
      if (text === undefined) {
        incomplete = true;
        return;
      }
      for (const [index, raw] of text.split(/\r?\n/u).entries()) {
        const line = raw.replace(/\s+#.*$/u, "").trim();
        if (!line || line.startsWith("#")) continue;
        const include = /^(?:-r\s+|--requirement(?:=|\s+))([\w./-]+)$/u.exec(line)?.[1];
        if (include) {
          const target = literalPath(posix.dirname(file), include);
          if (!target || ctx.owner(target) !== ctx.owner(file)) {
            incomplete = true;
            continue;
          }
          const parent = posix.dirname(target);
          if (
            (await ctx.missing(target)) ||
            (!ctx.entries.has(target) && (await ctx.missing(parent)))
          )
            observations.push({
              file,
              line: index + 1,
              key: "include",
              potential: true,
              detail: "An explicitly included Python requirements file is missing.",
            });
          else {
            lifecycleEdge(ctx, file, String(index), target, "installs-dependencies", "resolved");
            await visit(target, new Set([...chain, file]));
          }
        } else if (/^[-.]|[;@/\\]/u.test(line)) incomplete = true;
        else if (!requirement(line))
          observations.push({
            file,
            line: index + 1,
            key: "requirement",
            potential: true,
            detail: "The Python dependency line is invalid in the supported requirement syntax.",
          });
      }
    }
    for (const file of roots) await visit(file, new Set());
    const workers = await explicitPythonImports(ctx);
    observations.push(...workers.findings);
    incomplete ||= workers.incomplete;
    for (const [file, raw] of ctx.parsed.toml) {
      if (posix.basename(file) !== "pyproject.toml" || !ctx.includes(file)) continue;
      const metadata = record(record(raw)["project"]);
      const groups = [
        metadata["dependencies"],
        ...Object.values(record(metadata["optional-dependencies"])),
      ];
      const dependencyGroups = Object.values(record(record(raw)["dependency-groups"]));
      if (
        groups.some(
          (group) =>
            group !== undefined &&
            (!Array.isArray(group) || group.some((item) => typeof item !== "string")),
        ) ||
        dependencyGroups.some(
          (group) =>
            !Array.isArray(group) ||
            group.some((item: unknown) => {
              if (typeof item === "string") return false;
              const include = record(item);
              return (
                Object.keys(include).length !== 1 || typeof include["include-group"] !== "string"
              );
            }),
        )
      )
        observations.push({
          file,
          key: "metadata",
          potential: true,
          detail: "A Python dependency list contains an invalid declaration.",
        });
    }
    return assessment(observations, incomplete);
  },
};
