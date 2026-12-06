import { describe, expect, it } from "vitest";
import type { DeploymentFinding } from "../../src/index.js";
import {
  assessScenario,
  evaluate,
  metrics,
  summarizeSupported,
} from "../../benchmarks/diagnostics/evaluator.js";
import type { Fault, Scenario } from "../../benchmarks/diagnostics/corpus.js";

const fault: Fault = {
  rule: "RUN-002",
  file: "Dockerfile",
  why: "Node image is incompatible.",
  severity: "error",
  certainty: "confirmed",
  application: "backend",
  service: null,
  evidence: ["Dockerfile", "package.json"],
};
const scenario: Scenario = {
  id: "single",
  technology: "Docker",
  kind: "broken",
  split: "reserved",
  behavior: fault.why,
  files: {},
  faults: [fault],
  statuses: { "RUN-002": "evaluated" },
  forbidden: [],
  unsupported: [],
};
const finding: DeploymentFinding = {
  id: "run",
  ruleId: "RUN-002",
  title: "Mismatch",
  category: "runtime",
  severity: "error",
  certainty: "confirmed",
  confidence: 0.95,
  description: "Mismatch",
  rootCause: "Mismatch",
  impact: "Deployment",
  location: { relativePath: "Dockerfile" },
  evidence: [
    { label: "Docker image", detail: "Observed", location: { relativePath: "Dockerfile" } },
    { label: "Manifest", detail: "Observed", location: { relativePath: "package.json" } },
  ],
  application: "backend",
  recommendedAction: "Align the versions.",
  repairAvailable: false,
  relatedFindings: [],
};
const outcomes = [{ ruleId: "RUN-002", status: "evaluated" }] as const;

describe("diagnostic benchmark evaluator", () => {
  it("assigns the richer evidence to the fault that specifically requires it", () => {
    const general = { ...fault, evidence: ["Dockerfile"] };
    const narrow = { ...fault, why: "Manifest evidence is required for this fault." };
    const report = evaluate(
      { ...scenario, faults: [general, narrow] },
      {
        status: "complete",
        outcomes: [...outcomes],
        findings: [
          finding,
          { ...finding, id: "local-only", evidence: finding.evidence.slice(0, 1) },
        ],
      },
    );
    expect(report.truePositives).toEqual([general, narrow]);
    expect(report.falsePositives).toEqual([]);
    expect(report.falseNegatives).toEqual([]);
  });
  it("keeps strict service matches when duplicate rules share a file", () => {
    const services = ["gateway", "worker"];
    const result = evaluate(
      { ...scenario, faults: services.map((service) => ({ ...fault, service })) },
      {
        status: "complete",
        outcomes: [...outcomes],
        findings: services.map((service) => ({ ...finding, id: service, service })),
      },
    );
    expect(result.truePositives).toHaveLength(2);
    expect(result.alignment).toHaveLength(2);
    expect(result.alignment.every(({ service, ownership }) => service && ownership)).toBe(true);
  });
  it("does not allow duplicates to consume an expectation twice", () => {
    const result = evaluate(scenario, {
      status: "complete",
      outcomes: [...outcomes],
      findings: [finding, { ...finding, id: "duplicate" }],
    });
    expect(result.truePositives).toEqual([fault]);
    expect(result.falseNegatives).toEqual([]);
    expect(result.falsePositives.map(({ id }) => id)).toEqual(["duplicate"]);
    expect(result.exact).toBe(false);
  });
  it.each([
    { application: "frontend" },
    { service: "cache" },
    { evidence: [] },
    { location: { relativePath: "other/Dockerfile" } },
    {
      correlation: {
        id: "mismatch",
        reason: "different root causes",
        confidence: 0.65,
        sourceRuleIds: ["RUN-001", "RUN-002"],
      },
    },
  ])("rejects a mismatched identity, evidence, or group", (change) => {
    const result = evaluate(scenario, {
      status: "complete",
      outcomes: [...outcomes],
      findings: [{ ...finding, ...change }],
    });
    expect(result.truePositives).toEqual([]);
    expect(result.falseNegatives).toEqual([fault]);
    expect(result.falsePositives).toHaveLength(1);
  });
  it("keeps supported misses and incomplete healthy reports visible", () => {
    const partial = evaluate(scenario, {
      status: "partial",
      outcomes: [{ ruleId: "RUN-002", status: "unavailable" }],
      findings: [],
    });
    expect(partial.falseNegatives).toHaveLength(1);
    expect(partial.statuses).toEqual([
      { rule: "RUN-002", expected: "evaluated", actual: "unavailable" },
    ]);
    expect(
      evaluate(
        { ...scenario, kind: "healthy", faults: [], statuses: {} },
        { status: "partial", outcomes: [], findings: [] },
      ).exact,
    ).toBe(false);
  });
  it("reports severity disagreement while preserving the matched fault", () => {
    const result = evaluate(scenario, {
      status: "complete",
      outcomes: [...outcomes],
      findings: [{ ...finding, severity: "warning", certainty: "potential" }],
    });
    expect(result.truePositives).toEqual([fault]);
    expect(result.alignment[0]).toMatchObject({
      severity: false,
      certainty: false,
      ownership: true,
      evidence: true,
    });
    expect(result.exact).toBe(false);
  });
  it("uses the same supported population in every accuracy breakdown", () => {
    const rules = [{ id: "RUN-002", category: "runtime" }];
    const runs = [
      {
        ...scenario,
        ...evaluate(scenario, { status: "complete", outcomes: [...outcomes], findings: [finding] }),
      },
      ...(["gap", "ambiguous", "healthy"] as const).map((kind) => {
        const annotated = { ...scenario, kind, faults: [], statuses: {} };
        return {
          ...annotated,
          ...evaluate(annotated, { status: "complete", outcomes: [], findings: [finding] }),
        };
      }),
    ];
    const scores = summarizeSupported(runs, rules);
    expect(scores.supported).toEqual(metrics(1, 1, 0));
    expect(scores.byRule["RUN-002"]).toEqual(scores.supported);
    expect(scores.byCategory["runtime"]).toEqual(scores.supported);
    expect(scores.byTechnology["Docker"]).toEqual(scores.supported);
    expect(scores.bySplit["reserved"]).toEqual(scores.supported);
    expect(scores.byKind).toEqual({ broken: metrics(1, 0, 0), healthy: metrics(0, 1, 0) });
  });

  it("verifies a capability transition separately and retains strict surplus and misses", () => {
    const gap = { ...scenario, kind: "gap" as const, faults: [], statuses: {} };
    const assess = (findings: DeploymentFinding[]) =>
      assessScenario(gap, { findings, status: "complete", outcomes: [...outcomes] }, scenario);
    const verified = assess([finding]);
    expect(verified.frozen.falsePositives).toEqual([finding]);
    expect(verified.transition).toMatchObject({
      exact: true,
      truePositives: [fault],
      falsePositives: [],
    });

    const wrongOwner = { ...finding, application: "unrelated" };
    const mismatch = assess([wrongOwner]);
    expect(mismatch.transition).toMatchObject({
      exact: false,
      falsePositives: [wrongOwner],
      falseNegatives: [fault],
    });
    const extra = { ...finding, id: "duplicate" };
    expect(assess([finding, extra]).transition).toMatchObject({
      exact: false,
      falsePositives: [extra],
    });
    expect(
      assessScenario(gap, { findings: [finding], status: "complete", outcomes: [] }).transition,
    ).toBeUndefined();
  });

  it("retains the frozen completeness mismatch while checking the improved outcome independently", () => {
    const frozen: Scenario = {
      ...scenario,
      kind: "ambiguous",
      faults: [],
      statuses: { "RUN-002": "unavailable" },
    };
    const transition: Scenario = { ...scenario, kind: "healthy", faults: [] };
    const verdict = assessScenario(
      frozen,
      { findings: [], status: "complete", outcomes: [...outcomes] },
      transition,
    );
    expect(verdict.frozen).toMatchObject({
      exact: false,
      statuses: [{ rule: "RUN-002", expected: "unavailable", actual: "evaluated" }],
    });
    expect(verdict.transition?.exact).toBe(true);
    expect(
      assessScenario(
        frozen,
        {
          findings: [],
          status: "partial",
          outcomes: [...outcomes],
        },
        transition,
      ).transition?.exact,
    ).toBe(false);
  });
  it("computes rates and leaves zero-denominator rates undefined as JSON null", () => {
    expect(metrics(6, 2, 4)).toEqual({
      tp: 6,
      fp: 2,
      fn: 4,
      precision: 0.75,
      recall: 0.6,
      f1: 2 / 3,
    });
    expect(metrics(0, 0, 0)).toMatchObject({ precision: null, recall: null, f1: null });
    expect(metrics(0, 0, 1)).toMatchObject({ precision: null, recall: 0, f1: 0 });
  });
});
