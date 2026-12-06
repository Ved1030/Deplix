import { posix } from "node:path";
import type { Node } from "typescript";
import { literalPath, record } from "./context.js";
import { assessment, lifecycleEdge, startupTargets, words } from "./lifecycle.js";
import { buildOutput, workflows } from "./build-lifecycle.js";
import { pythonTokens } from "./environment-source.js";
import { sourceSyntax } from "./source.js";
import { explicitExecutableRemoval, nativeImageEvidence } from "./native-image-evidence.js";
import type { DiagnosticRule, Observation } from "./rules.js";

const nativeTools = new Set([
  "libreoffice",
  "soffice",
  "ffmpeg",
  "ffprobe",
  "tesseract",
  "convert",
  "magick",
  "gs",
  "pdftoppm",
  "pdftotext",
  "pdfinfo",
  "python",
  "python3",
  "node",
]);
const artifactAction = (step: Record<string, unknown>, kind: "upload" | "download") =>
  typeof step["uses"] === "string" &&
  new RegExp("^actions/" + kind + "-artifact@v[1-9]\\d*$", "u").test(step["uses"]);

export const workflowArtifacts: DiagnosticRule = {
  id: "CI-002",
  category: "cicd",
  title: "Explicit CI working directory or artifact contract is invalid",
  description:
    "Compare literal working directories and named Actions artifact consumption across required jobs.",
  technologies: ["GitHub Actions"],
  severity: "warning",
  impact:
    "The workflow may run outside its project or request an artifact its selected producer does not declare.",
  recommendation:
    "Align the job working directory and verify the upload name, path and declared dependency.",
  applies: (ctx) => workflows(ctx).length > 0,
  async evaluate(ctx) {
    const observations: Observation[] = [];
    let incomplete = false;
    for (const { file, config } of workflows(ctx)) {
      const jobs = record(config["jobs"]);
      for (const [job, raw] of Object.entries(jobs)) {
        ctx.scan.cancellationToken.throwIfCancelled();
        const current = record(raw);
        if (current["uses"] || current["if"] || !Array.isArray(current["steps"])) continue;
        const steps = current["steps"].map(record);
        const working =
          record(record(current["defaults"])["run"])["working-directory"] ??
          record(record(config["defaults"])["run"])["working-directory"];
        let build: Awaited<ReturnType<typeof buildOutput>>;
        for (const [i, step] of steps.entries()) {
          if (step["if"] !== undefined) continue;
          const setting = step["working-directory"] ?? working;
          const root = literalPath(".", setting ?? ".");
          if (
            root &&
            typeof step["run"] === "string" &&
            /^(?:npm|pnpm|yarn|bun) run build$/u.test(step["run"])
          ) {
            const manifest = record(ctx.parsed.json.get(posix.join(root, "package.json")));
            build = await buildOutput(ctx, root, step["run"], record(manifest["scripts"]));
          }
          if (build?.directory && artifactAction(step, "upload")) {
            const path = literalPath(".", record(step["with"])["path"]);
            const output = build.directory;
            if (
              path &&
              path !== "." &&
              path !== output &&
              !path.startsWith(output + "/") &&
              !output.startsWith(path + "/") &&
              ((await ctx.missing(path)) || (await ctx.missing(posix.dirname(path))))
            )
              observations.push({
                file,
                key: job + ":" + i + ":upload",
                potential: true,
                detail:
                  "The explicit upload path is absent and is outside the output of the declared build.",
              });
          }
          if (setting !== undefined && typeof step["run"] === "string") {
            const path = literalPath(".", setting);
            if (!path) incomplete = true;
            else if ((await ctx.missing(path)) || ctx.entries.get(path)?.isDirectory === false)
              observations.push({
                file,
                key: job + ":" + i + ":directory",
                potential: true,
                detail: "The explicit workflow working directory is absent or is not a directory.",
              });
          }
          if (!artifactAction(step, "download")) continue;
          const settings = record(step["with"]);
          const name = settings["name"];
          if (
            typeof name !== "string" ||
            !/^[\w.-]+$/u.test(name) ||
            settings["run-id"] ||
            settings["repository"] ||
            settings["github-token"]
          ) {
            incomplete = true;
            continue;
          }
          const needed =
            typeof current["needs"] === "string" ? [current["needs"]] : current["needs"];
          if (
            !Array.isArray(needed) ||
            !needed.length ||
            needed.length > 16 ||
            !needed.every((name) => typeof name === "string")
          )
            continue;
          const upstreams = needed.map((name: string) => record(jobs[name]));
          if (
            upstreams.some(
              (upstream) =>
                upstream["if"] ||
                upstream["uses"] ||
                upstream["strategy"] ||
                !Array.isArray(upstream["steps"]),
            )
          )
            continue;
          const uploads = upstreams
            .flatMap((upstream) => (upstream["steps"] as unknown[]).map(record))
            .filter((s) => artifactAction(s, "upload"));
          // Only diagnose an explicitly declared producer with an unambiguous set of uploads.
          if (!uploads.length) continue;
          const names = uploads.map((s) => record(s["with"])["name"]);
          if (
            uploads.some((s) => s["if"]) ||
            !names.every((n) => typeof n === "string" && /^[\w.-]+$/u.test(n))
          ) {
            incomplete = true;
            continue;
          }
          const producers = names.filter((candidate) => candidate === name).length;
          if (producers > 1) {
            incomplete = true;
            continue;
          }
          const mismatch = producers === 0;
          lifecycleEdge(
            ctx,
            file,
            job + ":" + i,
            file,
            "expects-artifact",
            mismatch ? "contradictory" : "resolved",
          );
          if (mismatch)
            observations.push({
              file,
              key: job + ":" + i + ":artifact",
              potential: true,
              detail:
                "The named download does not match any literal upload in its declared upstream artifact producer.",
            });
        }
      }
    }
    return assessment(observations, incomplete);
  },
};

function pythonCalls(text: string) {
  const tokens = pythonTokens(text);
  const at = (i: number) => tokens[i]?.token;
  const modules = new Set<string>();
  const calls: { tool: string; line: number; worker?: string }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (at(i) === "import" && at(i + 1) === "subprocess")
      modules.add(at(i + 2) === "as" ? (at(i + 3) ?? "") : "subprocess");
    if (
      !modules.has(at(i) ?? "") ||
      at(i + 1) !== "." ||
      !["run", "Popen", "call", "check_call", "check_output"].includes(at(i + 2) ?? "") ||
      at(i + 3) !== "(" ||
      at(i + 4) !== "["
    )
      continue;
    const tool = /^["']([\w./-]+)["']$/u.exec(at(i + 5) ?? "")?.[1];
    if (tool) calls.push({ tool, line: tokens[i]!.line });
  }
  return calls;
}

async function nodeCalls(
  ctx: Parameters<DiagnosticRule["evaluate"]>[0],
  file: string,
  text: string,
) {
  const { ts, source } = await sourceSyntax(ctx, file, text);
  const local = new Set<string>();
  const namespace = new Set<string>();
  const names = ["spawn", "spawnSync", "execFile", "execFileSync"];
  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      /^(?:node:)?child_process$/u.test(statement.moduleSpecifier.text)
    ) {
      const named = statement.importClause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) namespace.add(named.name.text);
      if (named && ts.isNamedImports(named))
        for (const item of named.elements)
          if (names.includes((item.propertyName ?? item.name).text)) local.add(item.name.text);
    }
    if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const)
      for (const decl of statement.declarationList.declarations) {
        const raw = decl.initializer?.getText(source);
        if (!raw || !/^require\(["'](?:node:)?child_process["']\)$/u.test(raw)) continue;
        if (ts.isIdentifier(decl.name)) namespace.add(decl.name.text);
        if (ts.isObjectBindingPattern(decl.name))
          for (const item of decl.name.elements)
            if (
              ts.isIdentifier(item.name) &&
              names.includes((item.propertyName ?? item.name).getText(source))
            )
              local.add(item.name.text);
      }
  }
  const pending: Node[] = [...source.statements].reverse();
  const calls: ReturnType<typeof pythonCalls> = [];
  for (let count = 0; pending.length && count < 16000; count++) {
    const node = pending.pop()!;
    if (ts.isCallExpression(node)) {
      const target = node.expression;
      const bound =
        (ts.isIdentifier(target) && local.has(target.text)) ||
        (ts.isPropertyAccessExpression(target) &&
          names.includes(target.name.text) &&
          ts.isIdentifier(target.expression) &&
          namespace.has(target.expression.text));
      const [tool, args] = node.arguments;
      if (bound && tool && ts.isStringLiteralLike(tool)) {
        const first = args && ts.isArrayLiteralExpression(args) ? args.elements[0] : undefined;
        const worker =
          /^python3?$/u.test(tool.text) &&
          first &&
          ts.isStringLiteralLike(first) &&
          /^\.\/[\w./-]+\.py$/u.test(first.text)
            ? first.text
            : undefined;
        calls.push({
          tool: tool.text,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          ...(worker ? { worker } : {}),
        });
      }
    }
    ts.forEachChild(node, (child) => {
      pending.push(child);
    });
  }
  return calls;
}

export const executableContracts: DiagnosticRule = {
  id: "RUN-007",
  category: "runtime",
  title: "An explicitly referenced local executable or worker is missing",
  description:
    "Trace literal startup subprocess paths and Node-to-Python worker targets without probing the host.",
  technologies: [
    "Node.js",
    "Python",
    "Docker",
    "LibreOffice",
    "FFmpeg",
    "Poppler",
    "ImageMagick",
    "Ghostscript",
    "Tesseract",
  ],
  severity: "warning",
  impact: "The selected application cannot use the declared project-local runtime artifact.",
  recommendation: "Provide the executable or worker at the selected project-relative path.",
  applies: (ctx) =>
    ctx.parsed.json.size > 0 ||
    ctx.parsed.toml.size > 0 ||
    [...ctx.entries.keys()].some((f) => posix.basename(f) === "Procfile"),
  async evaluate(ctx) {
    const observations: Observation[] = [];
    const sources = new Map<string, string>();
    const deployments = new Map<string, { file: string; service: string }[]>();
    nativeImageEvidence(ctx);
    let incomplete = false;
    for (const [file, raw] of ctx.parsed.json) {
      if (posix.basename(file) !== "package.json") continue;
      const root = posix.dirname(file);
      const command = words(record(record(raw)["scripts"])["start"]);
      if (command?.[0] === "node" && command.length === 2) {
        const source = literalPath(root, command[1]);
        if (source && ctx.entries.has(source) && ctx.includes(source)) sources.set(source, root);
      }
    }
    for (const { root, command, file, service } of await startupTargets(ctx)) {
      const tokens = words(command);
      if (!tokens || !["python", "python3", "node"].includes(tokens[0] ?? "")) continue;
      const source = literalPath(root, tokens[1]);
      if (source && ctx.entries.has(source) && ctx.includes(source)) sources.set(source, root);
      if (source && service) {
        const values = deployments.get(source) ?? [];
        values.push({ file, service });
        deployments.set(source, values);
      }
    }
    for (const [file, root] of [...sources].slice(0, 48)) {
      ctx.scan.cancellationToken.throwIfCancelled();
      const text = await ctx.text(file, true);
      if (text === undefined) {
        incomplete = true;
        continue;
      }
      if (!/subprocess|child_process/u.test(text)) continue;
      const calls = file.endsWith(".py") ? pythonCalls(text) : await nodeCalls(ctx, file, text);
      for (const { tool, line, worker } of calls) {
        if (!nativeTools.has(posix.basename(tool))) continue;
        if (/^\/usr\/(?:local\/)?bin\/[\w-]+$/u.test(tool)) {
          for (const deployment of deployments.get(file) ?? []) {
            const image = explicitExecutableRemoval(ctx, deployment.file, deployment.service, tool);
            if (!image) continue;
            lifecycleEdge(ctx, file, String(line), image, "runtime-dependency", "contradictory");
            observations.push({
              file,
              line,
              service: deployment.service,
              applicationFile: file,
              key: "removed-runtime-executable",
              potential: true,
              detail:
                "The selected Docker runtime stage explicitly removes the executable path invoked by the startup source.",
              evidence: [
                {
                  file: deployment.file,
                  detail: "This service selects the inspected startup and runtime stage.",
                },
                {
                  file: image,
                  detail:
                    "The last filesystem-changing instruction removes the explicit executable path.",
                },
              ],
            });
          }
        }
        const name = worker ?? (tool.startsWith("./") ? tool : undefined);
        if (!name) continue; // A PATH executable can be provided outside the project.
        const target = literalPath(root, name);
        if (!target) continue;
        const missing =
          (await ctx.missing(target)) ||
          (!ctx.entries.has(target) && (await ctx.missing(posix.dirname(target))));
        lifecycleEdge(
          ctx,
          file,
          String(line),
          target,
          "startup-entry",
          missing ? "contradictory" : "inferred",
        );
        if (missing)
          observations.push({
            file,
            line,
            key: "local-runtime-path",
            potential: true,
            detail: worker
              ? "The selected startup source invokes a Python worker absent at its explicit local path."
              : "The selected startup source invokes an executable absent at its explicit project-relative path.",
          });
      }
    }
    return assessment(observations, incomplete || sources.size > 48);
  },
};
