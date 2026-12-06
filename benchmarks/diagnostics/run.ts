import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { Deplix, listDiagnosticRules } from "../../src/index.js";
import {
  corpus as initialCorpus,
  corpusVersion as initialVersion,
  type Scenario,
} from "./corpus.js";
import { correctedCorpus, correctedVersion } from "./correction.js";
import { assessScenario, summarizeSupported } from "./evaluator.js";
import { sourceTransitions } from "./source-v1/transitions.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const args = process.argv.slice(2);
const initial = args.includes("--initial");
const closure = args.includes("--network-closure-v1");
const network = args.includes("--network-v1");
const infrastructure = args.includes("--infrastructure-v1");
const environment = args.includes("--environment-v1");
const source = args.includes("--source-v1");
const extension = closure
  ? "network-closure-v1"
  : network
    ? "network-v1"
    : infrastructure
      ? "infrastructure-v1"
      : environment
        ? "environment-v1"
        : source
          ? "source-v1"
          : undefined;
const transitions = args.includes("--source-transitions");
const annotation =
  closure && !args.includes("--closure-initial") ? "ground-truth-1.0.1" : "ground-truth";
const annotated = extension
  ? (JSON.parse(
      await readFile(
        new URL("./" + extension + "/" + annotation + ".json", import.meta.url),
        "utf8",
      ),
    ) as { version: string; scenarios: Scenario[] })
  : undefined;
// Cross-check transitions on the exact same fixture without changing the frozen score.
const transitionById = new Map(sourceTransitions.map((scenario) => [scenario.id, scenario]));
const corpus = transitions
  ? sourceTransitions
  : (annotated?.scenarios ?? (initial ? initialCorpus : correctedCorpus));
const corpusVersion = transitions
  ? "source-transitions-1.0.0"
  : annotated
    ? (closure
        ? "network-closure-"
        : network
          ? "network-"
          : infrastructure
            ? "infrastructure-"
            : environment
              ? "environment-"
              : "source-") + annotated.version
    : initial
      ? initialVersion
      : correctedVersion;
const groundTruthSha256 = digest(JSON.stringify(corpus));
const lock = new URL(
  transitions
    ? "./source-v1/transitions.sha256"
    : extension
      ? "./" + extension + "/" + annotation + ".sha256"
      : initial
        ? "./ground-truth.sha256"
        : "./ground-truth-1.0.1.sha256",
  import.meta.url,
);
if (args[0] === "--hash") {
  process.stdout.write(groundTruthSha256 + "\n");
  process.exit(0);
}
if ((await readFile(lock, "utf8")).trim() !== groundTruthSha256)
  throw new Error("Ground truth hash mismatch.");
const transitionGroundTruthSha256 = digest(JSON.stringify(sourceTransitions));
if (
  !extension &&
  !transitions &&
  (await readFile(new URL("./source-v1/transitions.sha256", import.meta.url), "utf8")).trim() !==
    transitionGroundTruthSha256
)
  throw new Error("Capability transition ground truth hash mismatch.");
const flag = (name: string) => args[args.indexOf(name) + 1];
const scenarioId = args.includes("--scenario") ? flag("--scenario") : undefined;
const output = args.includes("--output") ? flag("--output") : undefined;
const normalized = args.includes("--normalized");
const selected = corpus.filter(({ id }) => !scenarioId || id === scenarioId);
const rules = listDiagnosticRules();
if (!selected.length || new Set(corpus.map(({ id }) => id)).size !== corpus.length)
  throw new Error("Invalid scenario selection or duplicate scenario ID.");
if (
  !extension &&
  !transitions &&
  (corpus.length < 60 ||
    corpus.filter(({ kind }) => kind === "healthy").length < 20 ||
    corpus.filter(({ kind }) => kind === "ambiguous").length < 10 ||
    corpus.reduce((n, row) => n + row.faults.length, 0) < 100 ||
    rules
      .filter(({ id }) => id !== "DOCK-006" && id !== "NET-002" && id !== "PROXY-003")
      .some(
        ({ id }) =>
          !corpus.some(({ faults }) => faults.some(({ rule }) => rule === id)) ||
          !corpus.some(({ kind, forbidden }) => kind === "healthy" && forbidden.includes(id)),
      ))
)
  throw new Error("Corpus coverage requirements were not met.");

async function fileSet(directory: string, prefix = ""): Promise<Array<[string, string]>> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: Array<[string, string]> = [];
  for (const entry of entries) {
    const relative = prefix + entry.name;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await fileSet(path, relative + "/")));
    else if (entry.isFile())
      files.push([
        relative,
        createHash("sha256")
          .update(await readFile(path))
          .digest("hex"),
      ]);
    else throw new Error("Unexpected non-regular fixture entry.");
  }
  return files.sort(([a], [b]) => a.localeCompare(b, "en"));
}

async function run(scenario: Scenario) {
  const root = await mkdtemp(join(tmpdir(), "deplix-accuracy-"));
  try {
    for (const [file, content] of Object.entries(scenario.files)) {
      if (
        !/^[\w./-]+$/u.test(file) ||
        file.startsWith("/") ||
        file.split("/").some((part) => part === ".." || part === "." || !part)
      )
        throw new Error("Unsafe fixture path.");
      const target = join(root, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, { flag: "wx" });
    }
    const before = digest(JSON.stringify(await fileSet(root)));
    const started = performance.now();
    const report = await new Deplix().diagnose({
      workspace: root,
      scope: "production",
      ...(scenario.compose ? { compose: scenario.compose } : {}),
    });
    const durationMs = Math.round(performance.now() - started);
    const serialized = JSON.stringify(report);
    if (
      serialized.includes("-----BEGIN PRIVATE KEY-----") ||
      serialized.includes("A".repeat(64)) ||
      serialized.includes("synthetic-env-canary")
    )
      throw new Error("Synthetic secret appeared in diagnostic output.");
    const after = digest(JSON.stringify(await fileSet(root)));
    if (before !== after || report.statistics.filesModified !== 0)
      throw new Error("Diagnosis modified a fixture.");
    const candidate = extension || transitions ? undefined : transitionById.get(scenario.id);
    const { frozen: evaluation, transition } = assessScenario(
      scenario,
      report,
      candidate &&
        digest(JSON.stringify(candidate.files)) === digest(JSON.stringify(scenario.files))
        ? candidate
        : undefined,
    );
    const projection = ({
      id,
      ruleId,
      location,
      evidence,
      application,
      ownership,
      service,
      serviceOwnership,
      severity,
      certainty,
      correlation,
    }: (typeof report.findings)[number]) => ({
      id,
      ruleId,
      location,
      evidence: evidence.map((item) => item.location),
      application,
      ownership,
      service,
      serviceOwnership,
      severity,
      certainty,
      groups: correlation?.sourceRuleIds,
    });
    const projectEvaluation = (evaluated: typeof evaluation) => ({
      ...evaluated,
      falsePositives: evaluated.falsePositives.map(projection),
      forbidden: evaluated.forbidden.map(projection),
    });
    return {
      id: scenario.id,
      technology: scenario.technology,
      split: scenario.split,
      kind: scenario.kind,
      status: report.status,
      durationMs,
      fixtureSha256: before,
      filesModified: report.statistics.filesModified,
      outcomes: report.outcomes.map(
        ({ ruleId, status, reasonCode, sourceResolution, environmentResolution }) => ({
          ruleId,
          status,
          reasonCode,
          ...(sourceResolution ? { sourceResolution } : {}),
          ...(environmentResolution ? { environmentResolution } : {}),
        }),
      ),
      findings: report.findings.map(projection),
      evaluation: projectEvaluation(evaluation),
      ...(transition ? { transition: projectEvaluation(transition) } : {}),
      unsupported: scenario.unsupported,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const runs: Awaited<ReturnType<typeof run>>[] = [];
for (const scenario of selected) runs.push(await run(scenario));
const scores = summarizeSupported(
  runs.map(({ evaluation, ...run }) => ({ ...run, ...evaluation })),
  rules,
);
const supported = runs.filter(({ kind }) => kind === "healthy" || kind === "broken");
const healthy = supported.filter(({ kind }) => kind === "healthy");
const aligned = supported.flatMap(({ evaluation }) => evaluation.alignment);
const gaps = runs.filter(({ kind }) => kind === "gap");
const statuses = runs.flatMap(({ id, evaluation }) =>
  evaluation.statuses.map((status) => ({ scenario: id, ...status })),
);
const unmatchedOutcomes = statuses.filter(({ expected, actual }) => expected !== actual);
const fraction = (numerator: number, denominator: number) =>
  denominator ? numerator / denominator : null;
const agreement = Object.fromEntries(
  (
    [
      "ownership",
      "application",
      "service",
      "evidence",
      "severity",
      "certainty",
      "grouping",
    ] as const
  ).map((key) => [key, fraction(aligned.filter((item) => item[key]).length, aligned.length)]),
);
const aggregate = {
  ...scores,
  healthyFalseAlarmRate: fraction(
    healthy.filter(({ findings }) => findings.length).length,
    healthy.length,
  ),
  healthyIncomplete: healthy.filter(({ status }) => status !== "complete").length,
  exactPassRate: fraction(
    supported.filter(({ evaluation }) => evaluation.exact).length,
    supported.length,
  ),
  frozenExactPassRate: fraction(
    runs.filter(({ evaluation }) => evaluation.exact).length,
    runs.length,
  ),
  agreement,
  alignedObservations: aligned.length,
  distribution: Object.fromEntries(
    (["healthy", "broken", "ambiguous", "gap"] as const).map((kind) => [
      kind,
      runs.filter((run) => run.kind === kind).length,
    ]),
  ),
  capabilityGap: {
    knownProblems: gaps.length,
    reportedFindings: gaps.reduce((n, { findings }) => n + findings.length, 0),
    verifiedTransitions: gaps.filter(({ transition }) => transition?.exact).map(({ id }) => id),
    unassessedFindings: gaps
      .filter(({ transition }) => !transition)
      .reduce((n, { findings }) => n + findings.length, 0),
    unexpectedTransitionFindings: gaps.reduce(
      (n, { transition }) => n + (transition?.falsePositives.length ?? 0),
      0,
    ),
    missedTransitionFindings: gaps.reduce(
      (n, { transition }) => n + (transition?.falseNegatives.length ?? 0),
      0,
    ),
  },
  ambiguity: {
    scenarios: runs.filter(({ kind }) => kind === "ambiguous").length,
    partial: runs.filter(({ kind, status }) => kind === "ambiguous" && status === "partial").length,
    findings: runs
      .filter(({ kind }) => kind === "ambiguous")
      .reduce((n, { findings }) => n + findings.length, 0),
  },
  completeness: {
    partial: runs.filter(({ status }) => status === "partial").length,
    expectedOutcomes: statuses.length,
    matchedOutcomes: statuses.length - unmatchedOutcomes.length,
    unmatchedOutcomes,
  },
};
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const result = {
  reportingVersion: 2,
  ...(!extension && !transitions ? { transitionGroundTruthSha256 } : {}),
  corpusVersion,
  groundTruthSha256,
  commit,
  node: process.version,
  configuration: { scope: "production" },
  accuracy: aggregate,
  scenarios: runs.map(({ durationMs, evaluation, transition, ...scenario }) => ({
    ...scenario,
    ...(scenario.kind === "gap" ? { frozenEvaluation: evaluation } : evaluation),
    ...(transition ? { capabilityTransition: transition } : {}),
    ...(normalized ? {} : { durationMs }),
  })),
};
const rendered = JSON.stringify(result, null, 2) + "\n";
if (output) await writeFile(output, rendered, { flag: "wx" });
if (args.includes("--json") || normalized) {
  if (!output) process.stdout.write(rendered);
} else {
  process.stdout.write(
    `${runs.length} scenarios Â· supported TP ${aggregate.supported.tp}, FP ${aggregate.supported.fp}, FN ${aggregate.supported.fn}${output ? ` Â· report written to ${output}` : ""}\n`,
  );
}
