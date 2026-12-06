import type { DeploymentFinding, DiagnosticReport } from "../../src/index.js";
import type { Fault, Scenario } from "./corpus.js";

function ownership(fault: Fault, found: DeploymentFinding) {
  return (
    (found.application ?? null) === fault.application && (found.service ?? null) === fault.service
  );
}

function evidence(fault: Fault, found: DeploymentFinding) {
  return (
    found.location?.relativePath === fault.file &&
    fault.evidence.every((file) =>
      found.evidence.some((item) => item.location?.relativePath === file),
    )
  );
}

function grouping(fault: Fault, found: DeploymentFinding) {
  return (
    JSON.stringify([...(found.correlation?.sourceRuleIds ?? [])].sort()) ===
    JSON.stringify([...(fault.grouping ?? [])].sort())
  );
}

/** Maximum matching prevents one observation from satisfying two expectations. */
function matching(
  expected: readonly Fault[],
  actual: readonly DeploymentFinding[],
  suitable: (want: Fault, found: DeploymentFinding) => boolean,
) {
  const assigned = new Map<number, number>();
  function assign(index: number, visited: Set<number>): boolean {
    const want = expected[index]!;
    for (const [slot, found] of actual.entries()) {
      if (visited.has(slot) || !suitable(want, found)) continue;
      visited.add(slot);
      const previous = assigned.get(slot);
      if (previous === undefined || assign(previous, visited)) {
        assigned.set(slot, index);
        return true;
      }
    }
    return false;
  }
  expected.forEach((_fault, index) => assign(index, new Set()));
  return assigned;
}

export function metrics(tp: number, fp: number, fn: number) {
  return {
    tp,
    fp,
    fn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    f1: 2 * tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
  };
}

type BenchmarkReport = Pick<DiagnosticReport, "findings" | "outcomes" | "status">;

export function evaluate(scenario: Scenario, report: BenchmarkReport) {
  const matched = matching(
    scenario.faults,
    report.findings,
    (want, found) =>
      want.rule === found.ruleId &&
      ownership(want, found) &&
      evidence(want, found) &&
      grouping(want, found),
  );
  const foundExpected = new Set(matched.values());
  const falsePositives = report.findings.filter((_found, index) => !matched.has(index));
  const falseNegatives = scenario.faults.filter((_fault, index) => !foundExpected.has(index));
  // Retain strict pairs before using weaker evidence to explain the remaining errors.
  const identity = matching(
    falseNegatives,
    falsePositives,
    (want, found) =>
      want.rule === found.ruleId &&
      (want.file === found.location?.relativePath || ownership(want, found)),
  );
  const alignment = [
    ...[...matched].map(
      ([slot, index]) => [scenario.faults[index]!, report.findings[slot]!] as const,
    ),
    ...[...identity].map(
      ([slot, index]) => [falseNegatives[index]!, falsePositives[slot]!] as const,
    ),
  ].map(([want, found]) => {
    return {
      ownership: ownership(want, found),
      application: (found.application ?? null) === want.application,
      service: (found.service ?? null) === want.service,
      evidence: evidence(want, found),
      grouping: grouping(want, found),
      severity: want.severity === found.severity,
      certainty: want.certainty === found.certainty,
    };
  });
  const statuses = Object.entries(scenario.statuses).map(([rule, expected]) => ({
    rule,
    expected,
    actual: report.outcomes.find(({ ruleId }) => ruleId === rule)?.status ?? null,
  }));
  const forbidden = report.findings.filter(({ ruleId }) => scenario.forbidden.includes(ruleId));
  return {
    truePositives: [...foundExpected].sort((a, b) => a - b).map((i) => scenario.faults[i]!),
    falsePositives,
    falseNegatives,
    statuses,
    forbidden,
    alignment,
    exact:
      !falsePositives.length &&
      !falseNegatives.length &&
      !forbidden.length &&
      statuses.every(({ expected, actual }) => expected === actual) &&
      alignment.every(({ severity, certainty }) => severity && certainty) &&
      (scenario.kind !== "healthy" || report.status === "complete"),
  };
}

export function assessScenario(scenario: Scenario, report: BenchmarkReport, transition?: Scenario) {
  return {
    frozen: evaluate(scenario, report),
    transition: transition ? evaluate(transition, report) : undefined,
  };
}

type ScoredRun = Pick<Scenario, "kind" | "technology" | "split"> & {
  truePositives: readonly Pick<Fault, "rule">[];
  falsePositives: readonly Pick<DeploymentFinding, "ruleId">[];
  falseNegatives: readonly Pick<Fault, "rule">[];
};

export function summarizeSupported(
  runs: readonly ScoredRun[],
  rules: readonly { id: string; category: string }[],
) {
  const supported = runs.filter(({ kind }) => kind === "healthy" || kind === "broken");
  const summary = (group: readonly ScoredRun[]) =>
    metrics(
      group.reduce((n, r) => n + r.truePositives.length, 0),
      group.reduce((n, r) => n + r.falsePositives.length, 0),
      group.reduce((n, r) => n + r.falseNegatives.length, 0),
    );
  const breakdown = (field: "technology" | "split" | "kind") =>
    Object.fromEntries(
      [...new Set(supported.map((r) => r[field]))]
        .sort()
        .map((key) => [key, summary(supported.filter((r) => r[field] === key))]),
    );
  const byRule = Object.fromEntries(
    rules.map(({ id }) => [
      id,
      metrics(
        supported.reduce((n, r) => n + r.truePositives.filter(({ rule }) => rule === id).length, 0),
        supported.reduce(
          (n, r) => n + r.falsePositives.filter(({ ruleId }) => ruleId === id).length,
          0,
        ),
        supported.reduce(
          (n, r) => n + r.falseNegatives.filter(({ rule }) => rule === id).length,
          0,
        ),
      ),
    ]),
  );
  const byCategory = Object.fromEntries(
    [...new Set(rules.map(({ category }) => category))].sort().map((key) => {
      const totals = rules.filter(({ category }) => category === key).map(({ id }) => byRule[id]!);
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
  return {
    supported: summary(supported),
    byRule,
    byCategory,
    byTechnology: breakdown("technology"),
    bySplit: breakdown("split"),
    byKind: breakdown("kind"),
  };
}
