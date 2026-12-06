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
import { evaluate, metrics } from "./evaluator.js";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const args = process.argv.slice(2);
const initial = args.includes("--initial");
const corpus = initial ? initialCorpus : correctedCorpus;
const corpusVersion = initial ? initialVersion : correctedVersion;
const groundTruthSha256 = digest(JSON.stringify(corpus));
const lock = new URL(
  initial ? "./ground-truth.sha256" : "./ground-truth-1.0.1.sha256",
  import.meta.url,
);
if (args[0] === "--hash") {
  process.stdout.write(groundTruthSha256 + "\n");
  process.exit(0);
}
if ((await readFile(lock, "utf8")).trim() !== groundTruthSha256)
  throw new Error("Ground truth hash mismatch.");
const flag = (name: string) => args[args.indexOf(name) + 1];
const scenarioId = args.includes("--scenario") ? flag("--scenario") : undefined;
const output = args.includes("--output") ? flag("--output") : undefined;
const normalized = args.includes("--normalized");
const selected = corpus.filter(({ id }) => !scenarioId || id === scenarioId);
const rules = listDiagnosticRules();
if (!selected.length || new Set(corpus.map(({ id }) => id)).size !== corpus.length)
  throw new Error("Invalid scenario selection or duplicate scenario ID.");
if (
  corpus.length < 60 ||
  corpus.filter(({ kind }) => kind === "healthy").length < 20 ||
  corpus.filter(({ kind }) => kind === "ambiguous").length < 10 ||
  corpus.reduce((n, row) => n + row.faults.length, 0) < 100 ||
  rules.some(
    ({ id }) =>
      !corpus.some(({ faults }) => faults.some(({ rule }) => rule === id)) ||
      !corpus.some(({ kind, forbidden }) => kind === "healthy" && forbidden.includes(id)),
  )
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
    const report = await new Deplix().diagnose({ workspace: root, scope: "production" });
    const durationMs = Math.round(performance.now() - started);
    const serialized = JSON.stringify(report);
    if (serialized.includes("-----BEGIN PRIVATE KEY-----") || serialized.includes("A".repeat(64)))
      throw new Error("Synthetic secret appeared in diagnostic output.");
    const after = digest(JSON.stringify(await fileSet(root)));
    if (before !== after || report.statistics.filesModified !== 0)
      throw new Error("Diagnosis modified a fixture.");
    const evaluation = evaluate(scenario, report);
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
    return {
      id: scenario.id,
      technology: scenario.technology,
      split: scenario.split,
      kind: scenario.kind,
      status: report.status,
      durationMs,
      fixtureSha256: before,
      filesModified: report.statistics.filesModified,
      outcomes: report.outcomes.map(({ ruleId, status, reasonCode }) => ({
        ruleId,
        status,
        reasonCode,
      })),
      findings: report.findings.map(projection),
      ...evaluation,
      falsePositives: evaluation.falsePositives.map(projection),
      forbidden: evaluation.forbidden.map(projection),
      unsupported: scenario.unsupported,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const runs: Awaited<ReturnType<typeof run>>[] = [];
for (const scenario of selected) runs.push(await run(scenario));
const summary = (group: typeof runs) =>
  metrics(
    group.reduce((n, r) => n + r.truePositives.length, 0),
    group.reduce((n, r) => n + r.falsePositives.length, 0),
    group.reduce((n, r) => n + r.falseNegatives.length, 0),
  );
const breakdown = (field: "technology" | "split" | "kind") =>
  Object.fromEntries(
    [...new Set(runs.map((r) => r[field]))]
      .sort()
      .map((key) => [key, summary(runs.filter((r) => r[field] === key))]),
  );
const byRules = Object.fromEntries(
  rules.map(({ id }) => [
    id,
    metrics(
      runs.reduce((n, r) => n + r.truePositives.filter(({ rule }) => rule === id).length, 0),
      runs.reduce((n, r) => n + r.falsePositives.filter(({ ruleId }) => ruleId === id).length, 0),
      runs.reduce((n, r) => n + r.falseNegatives.filter(({ rule }) => rule === id).length, 0),
    ),
  ]),
);
const byCategory = Object.fromEntries(
  [...new Set(rules.map(({ category }) => category))].sort().map((key) => {
    const totals = rules.filter(({ category }) => category === key).map(({ id }) => byRules[id]!);
    return [
      key,
      metrics(
        totals.reduce((n, r) => n + r.tp, 0),
        totals.reduce((n, r) => n + r.fp, 0),
        totals.reduce((n, r) => n + r.fn, 0),
      ),
    ];
  }),
);
const supported = runs.filter(({ kind }) => kind === "healthy" || kind === "broken");
const healthy = runs.filter(({ kind }) => kind === "healthy");
const aligned = runs.flatMap(({ alignment }) => alignment);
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
  supported: summary(supported),
  byRule: byRules,
  byCategory,
  byTechnology: breakdown("technology"),
  bySplit: breakdown("split"),
  byKind: breakdown("kind"),
  healthyFalseAlarmRate: fraction(
    healthy.filter(({ findings }) => findings.length).length,
    healthy.length,
  ),
  healthyIncomplete: healthy.filter(({ status }) => status !== "complete").length,
  exactPassRate: fraction(runs.filter(({ exact }) => exact).length, runs.length),
  agreement,
  alignedObservations: aligned.length,
  distribution: Object.fromEntries(
    (["healthy", "broken", "ambiguous", "gap"] as const).map((kind) => [
      kind,
      runs.filter((run) => run.kind === kind).length,
    ]),
  ),
  capabilityGap: {
    knownProblems: runs.filter(({ kind }) => kind === "gap").length,
    reportedFindings: runs
      .filter(({ kind }) => kind === "gap")
      .reduce((n, { findings }) => n + findings.length, 0),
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
    expectedOutcomes: runs.flatMap(({ statuses }) => statuses).length,
    matchedOutcomes: runs
      .flatMap(({ statuses }) => statuses)
      .filter(({ actual, expected }) => actual === expected).length,
  },
};
const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const result = {
  corpusVersion,
  groundTruthSha256,
  commit,
  node: process.version,
  configuration: { scope: "production" },
  accuracy: aggregate,
  scenarios: runs.map(({ durationMs, ...scenario }) =>
    normalized ? scenario : { ...scenario, durationMs },
  ),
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
