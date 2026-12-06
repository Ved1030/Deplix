import { resolveCompose } from "./compose-selection.js";
import { createHash } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import { CancellationToken } from "../cli/utils/cancellation.js";
import { scanProject } from "../scanner/index.js";
import { loadDiagnosticIgnoreMatcher } from "../scanner/discovery/ignore-rules.js";
import type { DetectorContext } from "../scanner/types/index.js";
import { InvalidInputError } from "../errors/index.js";
import { validateProjectDirectory } from "../utils/paths.js";
import { redactSecrets } from "../security/secrets.js";
import type { DeplixConfig } from "../types/config.js";
import { DiagnosticContext } from "./context.js";
import { applies, builtinRules, type DiagnosticRule, type Observation } from "./rules.js";
import type {
  DeploymentFinding,
  DiagnosticOptions,
  DiagnosticOwnership,
  DiagnosticReport,
  DiagnosticRuleInfo,
  DiagnosticScope,
} from "./types.js";

export type {
  DeploymentFinding,
  DiagnosticOptions,
  DiagnosticOwnership,
  DiagnosticOutcome,
  DiagnosticProgress,
  DiagnosticReport,
  DiagnosticRuleInfo,
  DiagnosticScope,
  DiagnosticSourceResolution,
  DiagnosticEnvironmentResolution,
} from "./types.js";

const severities = ["critical", "error", "warning", "info"];

export class RuleRegistry {
  private readonly rules = new Map<string, DiagnosticRule>();

  constructor(rules: readonly DiagnosticRule[] = []) {
    for (const rule of rules) this.register(rule);
  }

  register(rule: DiagnosticRule): void {
    if (this.rules.has(rule.id)) throw new InvalidInputError("Duplicate diagnostic rule ID.");
    this.rules.set(rule.id, rule);
  }

  ordered(): DiagnosticRule[] {
    return [...this.rules.values()].sort((a, b) => a.id.localeCompare(b.id, "en"));
  }
}

export function listDiagnosticRules(category?: string): DiagnosticRuleInfo[] {
  return new RuleRegistry(builtinRules)
    .ordered()
    .filter((rule) => !category || rule.category === category)
    .map(({ id, category, title, severity, technologies, description }) => ({
      id,
      category,
      title,
      severity,
      technologies,
      description,
    }));
}

function clean(value: string): string {
  return redactSecrets(
    stripVTControlCharacters(value).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ""),
  ).slice(0, 600);
}

function cleanOwnership(ownership: DiagnosticOwnership): DiagnosticOwnership {
  return "id" in ownership
    ? { ...ownership, id: clean(ownership.id), relativePath: clean(ownership.relativePath) }
    : ownership;
}

function toFinding(
  rule: DiagnosticRule,
  candidate: Observation,
  scope: DiagnosticScope,
  ownership: DiagnosticOwnership,
  serviceOwnership: DiagnosticOwnership | undefined,
): DeploymentFinding {
  const location = {
    relativePath: clean(candidate.file),
    ...(candidate.line ? { line: candidate.line } : {}),
  };
  const hash = createHash("sha256")
    .update(JSON.stringify([candidate.file, candidate.line, candidate.service, candidate.key]))
    .digest("hex")
    .slice(0, 12);
  const detail = clean(candidate.detail);
  return {
    id: rule.id + "/" + hash,
    ruleId: rule.id,
    title: rule.title,
    category: rule.category,
    scope,
    severity: rule.severity,
    certainty: candidate.potential ? "potential" : "confirmed",
    confidence: candidate.potential ? 0.65 : 0.95,
    description: detail,
    rootCause: detail,
    impact: rule.impact,
    location,
    evidence: [
      { label: "Static configuration evidence", kind: "direct", detail, location },
      ...(candidate.evidence ?? []).map(({ file, detail }) => ({
        label: "Related configuration evidence",
        kind: "correlated" as const,
        detail: clean(detail),
        location: { relativePath: clean(file) },
      })),
    ],
    ...("id" in ownership ? { application: clean(ownership.id) } : {}),
    ownership: cleanOwnership(ownership),
    ...(serviceOwnership ? { serviceOwnership: cleanOwnership(serviceOwnership) } : {}),
    ...(candidate.service ? { service: clean(candidate.service) } : {}),
    recommendedAction: rule.recommendation,
    ...(candidate.expected ? { expected: clean(candidate.expected) } : {}),
    ...(rule.verification ? { verification: rule.verification } : {}),
    repairAvailable: false,
    relatedFindings: [],
  };
}

export async function diagnoseWorkspace(
  config: DeplixConfig,
  options: DiagnosticOptions = {},
  registry = new RuleRegistry(builtinRules),
): Promise<DiagnosticReport> {
  const started = performance.now();
  const rules = registry.ordered();
  const ruleId = options.rule?.toUpperCase();
  if (ruleId && !rules.some((rule) => rule.id === ruleId))
    throw new InvalidInputError("Unknown diagnostic rule ID.");
  if (options.category && !rules.some((rule) => rule.category === options.category))
    throw new InvalidInputError("Unknown diagnostic category.");
  if (options.severity && !severities.includes(options.severity))
    throw new InvalidInputError("Unknown diagnostic severity.");
  if (options.scope !== undefined && options.scope !== "production" && options.scope !== "all")
    throw new InvalidInputError("Unknown diagnostic scope. Use production or all.");
  const selected = new Set(
    rules
      .filter(
        (rule) =>
          (!ruleId || ruleId === rule.id) &&
          !options.excludeRules?.includes(rule.id) &&
          (!options.severity || options.severity === rule.severity) &&
          (!options.category || options.category === rule.category) &&
          (!config.diagnostics.enabledCategories ||
            config.diagnostics.enabledCategories.includes(rule.category)),
      )
      .map(({ id }) => id),
  );
  const filteredOutcome = (id: string): DiagnosticReport["outcomes"][number] => ({
    ruleId: id,
    status: "skipped",
    reasonCode: "filter",
    reason: "Excluded by diagnostic filters.",
  });
  const workspace = await validateProjectDirectory(options.workspace ?? config.projectPath);
  const result: DiagnosticReport = {
    schemaVersion: 1,
    workspace: clean(workspace),
    status: "complete",
    findings: [],
    outcomes: [],
    limitations: [
      "Static assessment only. Live runtime, deployment and service availability were not checked.",
    ],
    statistics: {
      registered: rules.length,
      selected: selected.size,
      excluded: 0,
      notApplicable: 0,
      scopeExcluded: 0,
      supplementalBytesRead: 0,
      filesDiscovered: 0,
      applicable: 0,
      evaluated: 0,
      skipped: 0,
      unavailable: 0,
      failed: 0,
      cancelled: 0,
      bySeverity: { critical: 0, error: 0, warning: 0, info: 0 },
      byCategory: {},
      applications: 0,
      services: 0,
      scanDurationMs: 0,
      durationMs: 0,
      filesInspected: 0,
      filesModified: 0,
    },
  };
  const token = new CancellationToken();
  const abort = () => token.cancel();
  options.signal?.addEventListener("abort", abort, { once: true });
  if (options.signal?.aborted) abort();
  let ctx: DiagnosticContext | undefined;
  try {
    token.throwIfCancelled();
    options.progress?.({ phase: "scan", completed: 0, total: 1 });
    let snapshot: DetectorContext | undefined;
    const intelligence = await scanProject({
      projectRoot: workspace,
      cancellationToken: token,
      enabledDetectors: [],
      disabledDetectors: [],
      config: {
        projectIgnoreMatcher: await loadDiagnosticIgnoreMatcher(workspace),
        ignoredDirectories: [
          ...config.ignoredDirectories,
          ...(config.diagnostics.ignoreDirectories ?? []),
        ],
        ignoredFiles: [...config.ignoredFiles, ...(config.diagnostics.ignoreFiles ?? [])],
      },
      inspectContext: (context) => {
        snapshot = context;
      },
    });
    if (!snapshot) throw new Error("Scanner inventory unavailable.");
    result.statistics.scanDurationMs = intelligence.scan.durationMs;
    result.statistics.filesInspected = intelligence.scan.uniqueFilesInspected;
    result.statistics.filesDiscovered = intelligence.scan.filesDiscovered;
    if (intelligence.scan.completionStatus !== "complete") {
      result.status = "partial";
      result.limitations.push("Project discovery returned incomplete results.");
    }
    ctx = new DiagnosticContext(
      snapshot,
      intelligence,
      options.scope,
      selected.has("SEC-002"),
      options.compose,
    );
    if (options.compose) {
      const effective = await resolveCompose(ctx);
      ctx.selectCompose(effective ?? new Map());
      if (!effective) {
        result.status = "partial";
        result.limitations.push(
          "The selected Compose files could not be merged within supported static semantics.",
        );
      }
    }
    let appId: string | undefined;
    if (options.app) {
      appId = ctx.selectOwner(options.app);
      if (!appId)
        throw new InvalidInputError(
          "Application selector must match exactly one discovered application.",
        );
    }
    const unique = new Map<string, DeploymentFinding>();
    const groups = new Map<string, DeploymentFinding>();
    for (const [index, rule] of rules.entries()) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      token.throwIfCancelled();
      if (!selected.has(rule.id)) {
        result.outcomes.push(filteredOutcome(rule.id));
        continue;
      }
      options.progress?.({
        phase: "rules",
        completed: index,
        total: rules.length,
        ruleId: rule.id,
      });
      ctx.beginRule(rule.id);
      const rejected = ctx.relationships.rejectedCount;
      try {
        token.throwIfCancelled();
        if (!applies(rule, ctx)) {
          result.outcomes.push({
            ruleId: rule.id,
            status: "skipped",
            reasonCode: "not-applicable",
            reason: "No applicable configuration was discovered.",
          });
          continue;
        }
        const evaluation = await rule.evaluate(ctx);
        token.throwIfCancelled();
        const observations = Array.isArray(evaluation)
          ? evaluation
          : (evaluation?.observations ?? []);
        if (rule.category === "security")
          for (const observation of observations) {
            if (!ctx.includes(observation.file, observation.containsKeyMaterial)) continue;
            const owner = ctx.ownership(observation);
            const component = ctx.relationships.component(
              "source",
              clean(observation.file),
              rule.id + ":" + (observation.line ?? 0),
              "id" in owner ? clean(owner.id) : undefined,
            );
            if (component)
              ctx.relationships.relate(
                "security-risk",
                component,
                undefined,
                "inferred",
                "observed",
                rule.id,
              );
          }
        const graphLimited = ctx.relationships.rejectedCount !== rejected;
        let inScope = 0;
        let matched = 0;
        for (const observation of observations) {
          if (!ctx.includes(observation.file, observation.containsKeyMaterial)) continue;
          inScope++;
          const serviceOwnership = ctx.serviceOwnership(observation);
          const ownership = ctx.ownership(observation, serviceOwnership);
          if (appId && (!("id" in ownership) || ownership.id !== appId)) continue;
          matched++;
          const finding = toFinding(
            rule,
            observation,
            ctx.scope(observation.file),
            ownership,
            serviceOwnership,
          );
          const relationship = observation.correlation;
          if (relationship) {
            const previous = groups.get(relationship.key);
            if (previous) {
              previous.correlation = {
                id: createHash("sha256").update(relationship.key).digest("hex").slice(0, 16),
                reason: relationship.reason,
                confidence: Math.min(previous.confidence, finding.confidence),
                sourceRuleIds: [
                  ...new Set([
                    ...(previous.correlation?.sourceRuleIds ?? [previous.ruleId]),
                    finding.ruleId,
                  ]),
                ],
              };
              for (const evidence of finding.evidence) {
                if (
                  !previous.evidence.some(
                    (item) =>
                      item.location?.relativePath === evidence.location?.relativePath &&
                      item.detail === evidence.detail,
                  )
                ) {
                  previous.evidence.push(evidence);
                }
              }
              continue;
            }
            groups.set(relationship.key, finding);
          }
          unique.set(finding.id, finding);
        }
        result.outcomes.push(
          (!Array.isArray(evaluation) &&
            (evaluation?.incomplete ||
              (!evaluation?.sourceResolution && !evaluation?.environmentResolution))) ||
            graphLimited
            ? {
                ruleId: rule.id,
                status: "unavailable",
                observationCount: matched,
                ...(evaluation ? { partial: true as const } : {}),
                reasonCode: graphLimited
                  ? "read-limit"
                  : (!Array.isArray(evaluation) && evaluation?.reasonCode) ||
                    rule.unavailableCode ||
                    "missing-evidence",
                reason: graphLimited
                  ? "The shared relationship index reached its resource limit."
                  : (!Array.isArray(evaluation) && evaluation?.reason) ||
                    rule.unavailableReason ||
                    "Required evidence was incomplete.",
              }
            : observations.length > 0 && inScope === 0
              ? {
                  ruleId: rule.id,
                  status: "skipped",
                  reasonCode: "scope",
                  reason: "All observed findings belong to excluded diagnostic scopes.",
                }
              : { ruleId: rule.id, status: "evaluated", observationCount: matched },
        );
        const outcome = result.outcomes.at(-1);
        if (outcome && !Array.isArray(evaluation) && evaluation?.sourceResolution)
          outcome.sourceResolution = evaluation.sourceResolution;
        if (outcome && !Array.isArray(evaluation) && evaluation?.environmentResolution)
          outcome.environmentResolution = evaluation.environmentResolution;
      } catch {
        if (token.isCancellationRequested) {
          result.outcomes.push({
            ruleId: rule.id,
            status: "cancelled",
            reasonCode: "execution",
            reason: "Execution stopped during rule evaluation.",
          });
          token.throwIfCancelled();
        }
        result.outcomes.push({
          ruleId: rule.id,
          status: "failed",
          reasonCode: "execution",
          reason: "Rule evaluation failed safely.",
        });
      } finally {
        const reads = ctx.finishRule();
        const outcome = result.outcomes.at(-1);
        if (reads && outcome?.ruleId === rule.id) {
          outcome.reads = reads;
          if (outcome.status === "unavailable") {
            const reasons = [
              [reads.oversized, "oversized"],
              [reads.budget, "budget-rejected"],
              [reads.inaccessible, "inaccessible"],
              [reads.excluded, "excluded"],
            ] as const;
            const details = reasons
              .filter(([count]) => count > 0)
              .map(([count, label]) => `${count} ${label}`);
            if (details.length) outcome.reason += ` File evidence includes ${details.join(", ")}.`;
          }
        }
      }
      result.findings = [...unique.values()];
    }
    options.progress?.({ phase: "rules", completed: rules.length, total: rules.length });
    if (ctx.relationships.incomplete) {
      result.status = "partial";
      result.limitations.push("The shared relationship index reached its resource limit.");
    }
  } catch (error) {
    if (error instanceof InvalidInputError && !token.isCancellationRequested) throw error;
    result.status = token.isCancellationRequested ? "cancelled" : "failed";
    result.limitations.push(
      result.status === "cancelled"
        ? "Execution was cancelled."
        : "Project intelligence could not be evaluated safely.",
    );
  } finally {
    if (ctx) {
      result.statistics.supplementalBytesRead = ctx.supplementalBytesRead;
      result.statistics.supplementalReads = { ...ctx.readCounts };
    }
    options.signal?.removeEventListener("abort", abort);
  }
  if (result.status === "cancelled" || result.status === "failed") {
    const recorded = new Set(result.outcomes.map(({ ruleId }) => ruleId));
    for (const rule of rules) {
      if (!recorded.has(rule.id))
        result.outcomes.push(
          !selected.has(rule.id)
            ? filteredOutcome(rule.id)
            : {
                ruleId: rule.id,
                status: result.status,
                reasonCode: "execution",
                reason: "Execution stopped before the rule completed.",
              },
        );
    }
  }
  result.findings.sort(
    (a, b) =>
      severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
      a.id.localeCompare(b.id, "en"),
  );
  for (const finding of result.findings) {
    result.statistics.bySeverity[finding.severity]++;
    result.statistics.byCategory[finding.category] =
      (result.statistics.byCategory[finding.category] ?? 0) + 1;
  }
  for (const { status } of result.outcomes) result.statistics[status]++;
  result.statistics.excluded = result.outcomes.filter(
    ({ reasonCode }) => reasonCode === "filter",
  ).length;
  result.statistics.notApplicable = result.outcomes.filter(
    ({ reasonCode }) => reasonCode === "not-applicable",
  ).length;
  result.statistics.scopeExcluded = result.outcomes.filter(
    ({ reasonCode }) => reasonCode === "scope",
  ).length;
  result.statistics.applicable = result.outcomes.length - result.statistics.skipped;
  result.statistics.applications = new Set(
    result.findings.flatMap(({ application }) => (application ? [application] : [])),
  ).size;
  result.statistics.services = new Set(
    result.findings.flatMap(({ service, location }) =>
      service ? [location?.relativePath + ":" + service] : [],
    ),
  ).size;
  result.statistics.durationMs = Math.round(performance.now() - started);
  if (result.status === "complete" && (result.statistics.failed || result.statistics.unavailable))
    result.status = "partial";
  return result;
}
