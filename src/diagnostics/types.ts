import type { DiagnosticCategory, DiagnosticSeverity } from "../types/diagnostics.js";
import type {
  DiagnosticEvidence,
  DiagnosticFinding,
  DiagnosticRuleMetadata,
} from "../types/findings.js";

export interface DiagnosticOptions {
  scope?: "production" | "all";
  workspace?: string;
  /** Ordered workspace-relative Compose files and explicitly active profiles for NET-002. */
  compose?: { files: readonly string[]; profiles?: readonly string[] };
  app?: string;
  category?: string;
  rule?: string;
  excludeRules?: readonly string[];
  severity?: string;
  signal?: AbortSignal;
  progress?: (event: DiagnosticProgress) => void;
}

export type DiagnosticScope =
  | "production"
  | "development"
  | "test"
  | "fixture"
  | "example"
  | "documentation"
  | "generated"
  | "deployment"
  | "infrastructure"
  | "workspace"
  | "unknown";

export interface DiagnosticProgress {
  phase: "scan" | "rules";
  completed: number;
  total: number;
  ruleId?: string;
}

export type DiagnosticOwnership =
  | { kind: "application" | "package" | "workspace"; id: string; relativePath: string }
  | { kind: "ambiguous" | "unresolved" };

export interface DeploymentFinding extends DiagnosticFinding {
  evidence: Array<DiagnosticEvidence & { kind?: "direct" | "correlated" }>;
  scope?: DiagnosticScope;
  expected?: string;
  verification?: string;
  certainty: "confirmed" | "potential" | "observation";
  rootCause: string;
  impact: string;
  /** Legacy selector for the owning boundary, including a workspace coordinator. */
  application?: string;
  ownership?: DiagnosticOwnership;
  /** Resolution of the service target, separately from ownership of its configuration. */
  serviceOwnership?: DiagnosticOwnership;
  service?: string;
  relatedFindings: string[];
  correlation?: { id: string; reason: string; confidence: number; sourceRuleIds: string[] };
}

export interface DiagnosticRuleInfo extends DiagnosticRuleMetadata {
  description: string;
  technologies: readonly string[];
}

export interface DiagnosticOutcome {
  ruleId: string;
  reads?: DiagnosticRuleReads;
  sourceResolution?: DiagnosticSourceResolution;
  environmentResolution?: DiagnosticEnvironmentResolution;
  /** In-scope observations before root-cause grouping. */
  observationCount?: number;
  partial?: true;
  status: "evaluated" | "skipped" | "unavailable" | "failed" | "cancelled";
  reason?: string;
  reasonCode?:
    | "filter"
    | "not-applicable"
    | "scope"
    | "missing-evidence"
    | "read-limit"
    | "execution"
    | "unsupported-syntax";
}

/** Counts only. Diagnostic environment output never contains provisioning values. */
export interface DiagnosticEnvironmentResolution {
  references: number;
  required: number;
  declarations: number;
  relationships: number;
  declared: number;
  supplied: number;
  requiredMissing: number;
  optional: number;
  defaulted: number;
  external: number;
  ambiguous: number;
  unsupported: number;
  incomplete: number;
}

export interface DiagnosticSourceResolution {
  candidates: number;
  inspected: number;
  excluded: number;
  resolved: number;
  missing: number;
  ambiguous: number;
  unsupported: number;
  incomplete: number;
}

export interface DiagnosticRuleReads {
  /** Unique candidate files, including those excluded before reading. */
  eligible: number;
  inspected: number;
  excluded: number;
  oversized: number;
  inaccessible: number;
  budget: number;
  /** Read requests, including cache hits and repeated attempts. */
  requests: number;
  cached: number;
  /** Fresh supplemental filesystem attempts made by this rule. */
  attempts: number;
}

export interface DiagnosticReport {
  schemaVersion: 1;
  workspace: string;
  status: "complete" | "partial" | "failed" | "cancelled";
  findings: DeploymentFinding[];
  outcomes: DiagnosticOutcome[];
  limitations: string[];
  statistics: {
    registered: number;
    selected?: number;
    excluded?: number;
    notApplicable?: number;
    scopeExcluded?: number;
    supplementalBytesRead?: number;
    supplementalReads?: {
      inspected: number;
      oversized: number;
      budget: number;
      inaccessible: number;
      excluded: number;
      reused: number;
    };
    filesDiscovered?: number;
    applicable: number;
    evaluated: number;
    skipped: number;
    unavailable: number;
    failed: number;
    cancelled: number;
    bySeverity: Record<DiagnosticSeverity, number>;
    byCategory: Partial<Record<DiagnosticCategory, number>>;
    applications: number;
    services: number;
    scanDurationMs: number;
    durationMs: number;
    filesInspected: number;
    filesModified: 0;
  };
}
