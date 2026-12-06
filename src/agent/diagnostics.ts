import {
  listDiagnosticRules,
  type DiagnosticOptions,
  type DiagnosticReport,
} from "../diagnostics/index.js";
import { report } from "./intelligence.js";

export function diagnosticFilters(argument: string): DiagnosticOptions | undefined {
  const parts = argument.trim().split(/\s+/u);
  if (!argument.trim()) return {};
  if (parts.length === 1 && listDiagnosticRules(argument).length) return { category: argument };
  const options: DiagnosticOptions = {};
  for (let index = 0; index < parts.length; index += 2) {
    const key = parts[index];
    const value = parts[index + 1];
    if (!value || value.startsWith("-")) return undefined;
    if (key === "--app") options.app = value;
    else if (key === "--category") options.category = value;
    else if (key === "--rule") options.rule = value;
    else if (key === "--severity") options.severity = value;
    else if (key === "--scope" && (value === "production" || value === "all"))
      options.scope = value;
    else return undefined;
  }
  return options;
}

export function diagnosticRulesReport(category?: string) {
  return report("Diagnostic rules", [
    {
      label: category || "Available rules",
      rows: listDiagnosticRules(category).map(
        (rule) => `${rule.id} · ${rule.category} · ${rule.title}`,
      ),
    },
  ]);
}

function ownershipLabel(finding: DiagnosticReport["findings"][number]): string | undefined {
  const ownership = finding.ownership;
  if (ownership && "id" in ownership) {
    const label = { application: "Application", package: "Package", workspace: "Workspace" }[
      ownership.kind
    ];
    return label + " " + ownership.id;
  }
  if (finding.application) return "Application " + finding.application;
  if (ownership?.kind === "ambiguous") return "Ambiguous owner";
  return undefined;
}

export function findingsReport(data: DiagnosticReport, filters: DiagnosticOptions = {}) {
  const findings = data.findings.filter(
    (item) =>
      (!filters.severity || filters.severity === item.severity) &&
      (!filters.rule || filters.rule.toUpperCase() === item.ruleId) &&
      (!filters.category || filters.category === item.category) &&
      (!filters.app ||
        filters.app === item.application ||
        (item.ownership &&
          "relativePath" in item.ownership &&
          filters.app.replaceAll("\\", "/") === item.ownership.relativePath)),
  );
  return report("Diagnostic summary", [
    {
      label: data.status,
      rows: [
        data.workspace,
        `${findings.length} matching findings · ${data.statistics.evaluated} evaluated checks · 0 files modified`,
        findings.length
          ? "Use /explain with a finding ID for details."
          : data.status === "complete" && data.statistics.evaluated === 0
            ? "No applicable checks ran for this selection."
            : data.status === "partial" && data.findings.length === 0
              ? "No findings were returned from this partial assessment."
              : data.status === "complete" &&
                  data.statistics.evaluated > 0 &&
                  data.findings.length === 0
                ? "No issues detected by the completed applicable static checks."
                : "No matching findings in this report. Review the execution status and limitations.",
      ],
    },
    {
      label: "Findings",
      rows: findings.map((item) =>
        [
          item.severity.toUpperCase(),
          item.certainty,
          item.id,
          item.title,
          item.location?.relativePath ?? "",
          ownershipLabel(item),
          item.service ? "Service " + item.service : undefined,
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    },
    { label: "Limitations", rows: data.limitations },
    diagnosticOutcomeSection(data),
  ]);
}

function diagnosticOutcomeSection(data: DiagnosticReport) {
  return {
    label: "Checks requiring attention",
    rows: data.outcomes
      .filter(
        ({ status }) => status === "unavailable" || status === "failed" || status === "cancelled",
      )
      .map(
        ({ ruleId, status, reason, partial }) =>
          `${ruleId} · ${partial ? "partially evaluated" : status} · ${reason ?? "No further details."}`,
      ),
  };
}

export function diagnosticStatusReport(data: DiagnosticReport) {
  const section = diagnosticOutcomeSection(data);
  return report("Diagnostic check status", [
    {
      label: data.status,
      rows: [
        `${data.statistics.registered} registered · ${data.statistics.selected ?? data.statistics.registered} selected · ${data.statistics.applicable} applicable`,
        `${data.statistics.evaluated} evaluated · ${data.statistics.unavailable} unavailable · ${data.statistics.failed} failed · ${data.statistics.cancelled} cancelled`,
        `${data.statistics.notApplicable ?? 0} not applicable · ${data.statistics.excluded ?? 0} excluded by filters · ${data.statistics.scopeExcluded ?? 0} excluded by scope`,
      ],
    },
    section,
    { label: "Limitations", rows: data.limitations },
  ]);
}

export function explainFinding(
  data: DiagnosticReport,
  reference: string,
  recommendationOnly: boolean,
) {
  const target = reference.toUpperCase();
  const matches =
    target === "FIRST"
      ? data.findings.slice(0, 1)
      : data.findings.filter((item) => item.id.toUpperCase() === target || item.ruleId === target);
  if (matches.length !== 1)
    return matches.length
      ? `Use an exact finding ID: ${matches
          .slice(0, 10)
          .map(({ id }) => id)
          .join(", ")}.`
      : "Finding unavailable. Use /issues to see finding IDs.";
  const [finding] = matches;
  if (!finding) return "Finding unavailable.";
  const owner = ownershipLabel(finding);
  return report(finding.title, [
    ...(recommendationOnly
      ? []
      : [
          {
            label: `${finding.severity} · ${finding.certainty} · confidence ${finding.confidence}`,
            rows: [
              finding.rootCause,
              finding.impact,
              ...(finding.expected ? [finding.expected] : []),
              ...(owner ? [owner] : []),
              ...(finding.service ? ["Service " + finding.service] : []),
              ...(finding.scope ? [`Scope · ${finding.scope}`] : []),
              ...(finding.correlation ? [finding.correlation.reason] : []),
              ...finding.evidence.map(
                ({ detail, location }) =>
                  `${location?.relativePath ?? ""}${location?.line ? ":" + location.line : ""} · ${detail}`,
              ),
            ],
          },
        ]),
    {
      label: "Recommended action",
      rows: [finding.recommendedAction, ...(finding.verification ? [finding.verification] : [])],
    },
  ]);
}
