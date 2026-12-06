import { posix } from "node:path";
import { literalPath, record, type DiagnosticContext } from "./context.js";
import { assessment, expandScript, lifecycleEdge, platformTargets, words } from "./lifecycle.js";
import { sourceSyntax } from "./source.js";
import { tsupArtifacts } from "./tsup-artifacts.js";
import { workspacePackages } from "./source-packages.js";
import type { DiagnosticRule, Observation } from "./rules.js";

export function workflows(ctx: DiagnosticContext) {
  return [...ctx.parsed.yaml].flatMap(([file, raw]) =>
    /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(file) && ctx.includes(file)
      ? [{ file, config: record(raw) }]
      : [],
  );
}

function tsConfig(
  ctx: DiagnosticContext,
  file: string,
  seen: ReadonlySet<string> = new Set(),
):
  | {
      options: Record<string, unknown>;
      files: unknown;
    }
  | undefined {
  if (seen.size >= 8 || seen.has(file)) return;
  const raw = ctx.parsed.json.get(file);
  if (!raw) return;
  const config = record(raw);
  const parent = config["extends"];
  let inherited: { options: Record<string, unknown>; files: unknown } | undefined;
  if (parent !== undefined) {
    if (typeof parent !== "string" || !/^\.\.?\//u.test(parent)) return;
    const target = literalPath(
      posix.dirname(file),
      parent.endsWith(".json") ? parent : parent + ".json",
    );
    if (!target || ctx.owner(target) !== ctx.owner(file)) return;
    inherited = tsConfig(ctx, target, new Set([...seen, file]));
    if (!inherited) return;
  }
  const options = { ...inherited?.options, ...record(config["compilerOptions"]) };
  for (const key of ["rootDir", "outDir", "outFile"]) {
    const value = record(config["compilerOptions"])[key];
    if (value !== undefined) options[key] = literalPath(posix.dirname(file), value);
  }
  return { options, files: config["files"] ?? inherited?.files };
}

async function frameworkOptions(
  ctx: DiagnosticContext,
  root: string,
  framework: "next" | "vite" | "tsup" | "esbuild",
) {
  const matching = [".js", ".cjs", ".mjs", ".ts", ".mts", ".cts"]
    .map((ext) => posix.join(root, framework + ".config" + ext))
    .filter((file) => ctx.entries.has(file));
  if (!matching.length) return { options: {} as Record<string, unknown> };
  if (matching.length !== 1) return;
  const file = matching[0]!;
  const text = await ctx.text(file);
  if (text === undefined) return;
  const { ts, source } = await sourceSyntax(ctx, file, text);
  for (const statement of source.statements) {
    let body = ts.isExportAssignment(statement) ? statement.expression : undefined;
    if (
      !body &&
      ts.isExpressionStatement(statement) &&
      ts.isBinaryExpression(statement.expression) &&
      statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      statement.expression.left.getText(source) === "module.exports"
    )
      body = statement.expression.right;
    if (
      body &&
      ts.isCallExpression(body) &&
      ts.isIdentifier(body.expression) &&
      body.expression.text === "defineConfig" &&
      body.arguments.length === 1
    )
      body = body.arguments[0];
    if (!body || !ts.isObjectLiteralExpression(body)) continue;
    function object(node: typeof body, depth = 0): Record<string, unknown> | undefined {
      if (!node || !ts.isObjectLiteralExpression(node) || depth > 2) return;
      const output: Record<string, unknown> = Object.create(null);
      for (const item of node.properties) {
        if (
          !ts.isPropertyAssignment(item) ||
          (!ts.isIdentifier(item.name) && !ts.isStringLiteral(item.name))
        )
          return;
        const name = item.name.text;
        const expression = item.initializer;
        if (ts.isStringLiteralLike(expression)) output[name] = expression.text;
        else if (ts.isObjectLiteralExpression(expression))
          output[name] = object(expression, depth + 1);
        else if (
          ["outDir", "distDir", "output", "build", "base", "entry", "outfile"].includes(name)
        )
          return;
      }
      return output;
    }
    const options = object(body);
    if (options) return { file, options };
  }
}

interface Output {
  artifacts?: ReadonlySet<string>;
  directory?: string;
  artifact?: string;
  noEmit?: boolean;
  evidence?: string;
  kind: "next" | "vite" | "tsc" | "tsup" | "esbuild";
  mode?: unknown;
}

export async function buildOutput(
  ctx: DiagnosticContext,
  root: string,
  command: unknown,
  scripts: Record<string, unknown>,
): Promise<Output | undefined> {
  const tokens = expandScript(command, scripts);
  if (!tokens) return;
  const [tool, mode] = tokens;
  if ((tool === "next" || tool === "vite") && mode === "build" && tokens.length === 2) {
    const found = await frameworkOptions(ctx, root, tool);
    if (!found) return;
    const options = found.options;
    const kind = tool;
    const configuration = tool === "vite" ? record(options["build"]) : options;
    const output =
      tool === "vite"
        ? (configuration["outDir"] ?? "dist")
        : options["output"] === "export"
          ? "out"
          : (options["distDir"] ?? ".next");
    const directory = literalPath(root, output);
    if (!directory) return;
    return {
      kind,
      directory,
      mode: options["output"],
      ...(found.file ? { evidence: found.file } : {}),
      ...(tool === "next" && options["output"] === "standalone"
        ? { artifact: posix.join(directory, "standalone/server.js") }
        : {}),
    };
  }
  if (
    tool === "tsc" &&
    (tokens.length === 1 || (tokens.length === 3 && ["-p", "--project"].includes(mode ?? "")))
  ) {
    const file = literalPath(root, tokens[2] ?? "tsconfig.json");
    const config = file && tsConfig(ctx, file);
    if (!file || !config) return;
    const options = config.options;
    const output = options["outDir"];
    const sourceRoot = options["rootDir"];
    const first =
      Array.isArray(config.files) && config.files.length === 1
        ? literalPath(posix.dirname(file), config.files[0])
        : undefined;
    let artifact: string | undefined;
    if (typeof sourceRoot === "string" && typeof output === "string" && first) {
      const relative = posix.relative(sourceRoot, first);
      if (
        !relative.startsWith("..") &&
        /\.[cm]?tsx?$/u.test(relative) &&
        !/\.d\.[cm]?ts$/u.test(relative)
      )
        artifact = posix.join(
          output,
          relative.replace(/\.(?:mts|cts|tsx?)$/u, (ext) =>
            ext === ".mts" ? ".mjs" : ext === ".cts" ? ".cjs" : ".js",
          ),
        );
    }
    return {
      kind: "tsc",
      noEmit: options["noEmit"] === true || options["emitDeclarationOnly"] === true,
      ...(typeof output === "string" ? { directory: output } : {}),
      ...(artifact ? { artifact } : {}),
      evidence: file,
    };
  }
  if (tool === "tsup" || tool === "esbuild") {
    if (tool === "tsup" && tokens.length === 1) {
      const output = await tsupArtifacts(ctx, root);
      if (output)
        return {
          kind: tool,
          artifacts: output.artifacts,
          evidence: output.file,
          ...(output.directory ? { directory: output.directory } : {}),
        };
    }
    const config = tokens.length === 1 ? await frameworkOptions(ctx, root, tool) : undefined;
    if (tokens.length === 1 && !config) return;
    const flag = (name: string) =>
      tokens.find((x) => x.startsWith(name + "="))?.slice(name.length + 1) ??
      (tokens.includes(name) ? tokens[tokens.indexOf(name) + 1] : undefined);
    const out = literalPath(
      root,
      flag("--outDir") ?? flag("--outdir") ?? config?.options["outDir"],
    );
    const artifact = literalPath(root, flag("--outfile") ?? config?.options["outfile"]);
    if (out || artifact)
      return {
        kind: tool,
        ...(out ? { directory: out } : {}),
        ...(artifact ? { artifact } : {}),
        ...(config?.file ? { evidence: config.file } : {}),
      };
  }
}

export const buildContracts: DiagnosticRule = {
  id: "BUILD-003",
  category: "build",
  title: "Build and deployment artifact contracts disagree",
  description:
    "Compare literal build declarations with artifact paths required by startup or static hosting.",
  technologies: ["TypeScript", "Node.js", "Next.js", "Vite", "tsup", "esbuild"],
  severity: "warning",
  impact: "The deployment may expect an artifact that differs from the declared build output.",
  recommendation: "Align the selected build, output directory and startup or publish target.",
  applies: (ctx) => ctx.parsed.json.size > 0,
  async evaluate(ctx) {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const [file, raw] of ctx.parsed.json) {
      if (posix.basename(file) !== "package.json" || !ctx.includes(file)) continue;
      ctx.scan.cancellationToken.throwIfCancelled();
      const root = posix.dirname(file);
      const scripts = record(record(raw)["scripts"]);
      if (typeof scripts["build"] !== "string") continue;
      const output = await buildOutput(ctx, root, scripts["build"], scripts);
      const start = expandScript(scripts["start"], scripts);
      const wanted =
        start?.[0] === "node" && start.length === 2 ? literalPath(root, start[1]) : undefined;
      if (!output) {
        incomplete ||=
          !!wanted && /^(?:tsc|vite build|next build|tsup|esbuild)(?:\s|$)/u.test(scripts["build"]);
        continue;
      }
      const directConfig = record(ctx.parsed.json.get(posix.join(root, "tsconfig.json")));
      const coveredByBuild002 =
        output.kind === "tsc" &&
        scripts["build"] === "tsc" &&
        typeof scripts["start"] === "string" &&
        /^node \.\/[\w./-]+\.js$/u.test(scripts["start"]) &&
        !Object.hasOwn(scripts, "prestart") &&
        !Object.hasOwn(scripts, "postbuild") &&
        !directConfig["extends"] &&
        !directConfig["references"] &&
        !output.noEmit &&
        !!output.directory &&
        output.directory !== "." &&
        !!wanted &&
        !wanted.startsWith(output.directory + "/");
      const mismatch =
        wanted &&
        !ctx.entries.has(wanted) &&
        (output.noEmit ||
          (!!output.artifact && wanted !== output.artifact) ||
          (!!output.artifacts && !output.artifacts.has(wanted)));
      const nextServer =
        output.kind === "next" &&
        ["standalone", "export"].includes(String(output.mode)) &&
        start?.[0] === "next" &&
        start[1] === "start";
      if (wanted)
        lifecycleEdge(
          ctx,
          file,
          "build-start",
          output.artifact ?? output.directory ?? wanted,
          "expects-artifact",
          mismatch ? "contradictory" : "inferred",
        );
      if ((mismatch && !coveredByBuild002) || nextServer)
        observations.push({
          file,
          key: "startup-artifact",
          potential: true,
          detail: nextServer
            ? "The selected Next.js build mode does not use the declared framework server startup command."
            : output.noEmit
              ? "The declared TypeScript build emits no runnable JavaScript for the startup artifact."
              : "The exact artifact emitted by the supported build does not match the startup entry.",
          ...(output.evidence
            ? {
                evidence: [
                  {
                    file: output.evidence,
                    detail: "This build configuration establishes the artifact contract.",
                  },
                ],
              }
            : {}),
        });
    }
    for (const { file, root, config, slot } of platformTargets(ctx)) {
      const manifest = posix.join(root, "package.json");
      const scripts = record(record(ctx.parsed.json.get(manifest))["scripts"]);
      const command = config["buildCommand"] ?? config["command"];
      const publish = literalPath(
        root,
        config["publish"] ?? config["outputDirectory"] ?? config["staticPublishPath"],
      );
      if (!command || !publish) continue;
      const output = await buildOutput(ctx, root, command, scripts);
      if (!output?.directory) {
        incomplete = true;
        continue;
      }
      const staticNext =
        output.kind === "next" &&
        output.mode !== "export" &&
        /^(?:netlify\.toml|render\.ya?ml)$/u.test(posix.basename(file));
      lifecycleEdge(
        ctx,
        file,
        slot,
        output.directory,
        "expects-artifact",
        staticNext || publish !== output.directory ? "contradictory" : "inferred",
      );
      if (staticNext || publish !== output.directory)
        observations.push({
          file,
          key: slot + ":publish",
          applicationFile: manifest,
          potential: true,
          detail: staticNext
            ? "The explicit static publish target selects a Next.js server build without static export."
            : "The explicit publish directory differs from the output of the declared build command.",
          evidence: [
            {
              file: output.evidence ?? manifest,
              detail: "The project declares the selected build output.",
            },
          ],
        });
    }
    return assessment(observations, incomplete);
  },
};

const lockfiles: Record<string, readonly string[]> = {
  npm: ["package-lock.json", "npm-shrinkwrap.json"],
  pnpm: ["pnpm-lock.yaml"],
  yarn: ["yarn.lock"],
  bun: ["bun.lock", "bun.lockb"],
};
const executables: Record<string, string> = {
  tsc: "typescript",
  vite: "vite",
  next: "next",
  tsup: "tsup",
  esbuild: "esbuild",
};

function packageInstall(tokens: string[] | undefined) {
  const pin =
    tokens?.[0] === "corepack"
      ? /^(npm|pnpm|yarn)@(\d+\.\d+\.\d+)$/u.exec(tokens[1] ?? "")
      : undefined;
  if (pin) tokens = [pin[1]!, ...tokens!.slice(2)];
  if (
    !tokens ||
    !Object.hasOwn(lockfiles, tokens[0] ?? "") ||
    !["ci", "install"].includes(tokens[1] ?? "")
  )
    return;
  const manager = tokens[0]!;
  return {
    manager,
    version: pin?.[2],
    frozen:
      tokens[1] === "ci" || tokens.includes("--frozen-lockfile") || tokens.includes("--immutable"),
    production:
      tokens.includes("--omit=dev") || tokens.includes("--prod") || tokens.includes("--production"),
  };
}

export const installationContracts: DiagnosticRule = {
  id: "DEP-008",
  category: "dependencies",
  title: "Explicit installation conflicts with the project build",
  description:
    "Check literal install and build commands against the package manager, lockfile and dependency declarations.",
  technologies: ["npm", "pnpm", "Yarn", "Bun", "GitHub Actions"],
  severity: "warning",
  impact:
    "The install or subsequent build may fail using the declared package manager and dependency mode.",
  recommendation:
    "Select the declared package manager and include the dependencies needed to build.",
  applies: (ctx) => ctx.parsed.json.size > 0,
  evaluate(ctx) {
    const observations: Observation[] = [];
    function check(file: string, root: string, slot: string, command: unknown, build: unknown) {
      const manifest = posix.join(root, "package.json");
      const pkg = record(ctx.parsed.json.get(manifest));
      const install = packageInstall(words(command));
      if (!install || !ctx.parsed.json.has(manifest)) return;
      const declared = /^(npm|pnpm|yarn|bun)@(\d+\.\d+\.\d+)(?:\+sha[\w.-]+)?$/u.exec(
        String(pkg["packageManager"]),
      );
      const manager = declared?.[1];
      const workspace =
        root !== "." &&
        (ctx.entries.has("pnpm-workspace.yaml") ||
          record(ctx.parsed.json.get("package.json"))["workspaces"] !== undefined);
      let detail: string | undefined;
      if (manager && manager !== install.manager)
        detail =
          "The explicit install command uses a different package manager from the selected manifest.";
      else if (declared && install.version && declared[2] !== install.version)
        detail =
          "The explicit Corepack selection pins a different version from the selected manifest.";
      else if (
        install.frozen &&
        !workspace &&
        manager === install.manager &&
        !lockfiles[manager]!.some((name) => ctx.entries.has(posix.join(root, name)))
      )
        detail =
          "The explicit immutable install lacks a matching lockfile in the selected project.";
      else if (install.production) {
        const command = words(build);
        const selector =
          root === "." &&
          command &&
          (command[0] === "npm" &&
          command[1] === "run" &&
          command[2] === "build" &&
          command.length === 5 &&
          command[3] === "--workspace"
            ? command[4]
            : command.length === 5 &&
                command[3] === "run" &&
                command[4] === "build" &&
                ((command[0] === "pnpm" && command[1] === "--filter") ||
                  (command[0] === "yarn" && command[1] === "workspace"))
              ? command[2]
              : undefined);
        const selected =
          selector && command?.[0] === install.manager
            ? workspacePackages(ctx).packages.filter(
                ([path, value]) =>
                  record(value)["name"] === selector || "./" + posix.dirname(path) === selector,
              )
            : [];
        const target = selected.length === 1 ? record(selected[0]![1]) : pkg;
        const tool = expandScript(
          selected.length === 1 ? "npm run build" : build,
          record(target["scripts"]),
        )?.[0];
        const dependency = tool && executables[tool];
        if (
          dependency &&
          Object.hasOwn(record(target["devDependencies"]), dependency) &&
          !Object.hasOwn(record(target["dependencies"]), dependency) &&
          !Object.hasOwn(record(pkg["dependencies"]), dependency)
        )
          detail =
            "The explicit production-only install excludes a dependency required by the declared build.";
      }
      lifecycleEdge(
        ctx,
        file,
        slot,
        manifest,
        "installs-dependencies",
        detail ? "contradictory" : "inferred",
      );
      if (detail)
        observations.push({
          file,
          key: slot + ":install",
          applicationFile: manifest,
          potential: true,
          detail,
          ...(file === manifest
            ? {}
            : {
                evidence: [
                  {
                    file: manifest,
                    detail:
                      "The selected manifest establishes package-manager or dependency requirements.",
                  },
                ],
              }),
        });
    }
    for (const { file, root, config, slot } of platformTargets(ctx))
      check(
        file,
        root,
        slot,
        config["installCommand"],
        config["buildCommand"] ?? config["command"],
      );
    for (const { file, config } of workflows(ctx))
      for (const [job, raw] of Object.entries(record(config["jobs"]))) {
        const entry = record(raw);
        if (entry["if"] || entry["uses"] || !Array.isArray(entry["steps"])) continue;
        const working =
          record(record(entry["defaults"])["run"])["working-directory"] ??
          record(record(config["defaults"])["run"])["working-directory"] ??
          ".";
        const steps = entry["steps"].map(record);
        for (const [i, step] of steps.entries()) {
          if (step["if"] || step["shell"]) continue;
          const root = literalPath(".", step["working-directory"] ?? working);
          if (!root) continue;
          const next = steps[i + 1];
          const build =
            next &&
            !next["if"] &&
            (next["working-directory"] ?? working) === (step["working-directory"] ?? working)
              ? next["run"]
              : undefined;
          check(file, root, job + ":" + i, step["run"], build);
        }
      }
    return observations;
  },
};
