import type { DiagnosticCategory, DiagnosticSeverity } from "./diagnostics.js";

/** A file location within a project. */
export interface FileLocation {
  /** Path relative to the project root, using forward slashes. */
  relativePath: string;
  /** Optional 1-based line number. */
  line?: number;
  /** Optional 1-based column number. */
  column?: number;
}

/** A single piece of supporting evidence for a diagnostic finding. */
export interface DiagnosticEvidence {
  /** Short human-readable label describing the evidence. */
  label: string;
  /** The observed value or excerpt. */
  detail: string;
  /** Optional file location the evidence came from. */
  location?: FileLocation;
}

/** Metadata describing a diagnostic rule. */
export interface DiagnosticRuleMetadata {
  /** Stable, unique rule identifier, e.g. "frontend/missing-build-script". */
  id: string;
  /** Human-readable rule title. */
  title: string;
  /** Default severity assigned by the rule. */
  severity: DiagnosticSeverity;
  /** Category the rule belongs to. */
  category: DiagnosticCategory;
}

/** Confidence that a finding is a true positive, in the range 0..1. */
export type Confidence = number;

/** A single diagnostic finding produced by a rule (future engine). */
export interface DiagnosticFinding {
  /** Unique identifier for this finding instance. */
  id: string;
  /** Identifier of the rule that produced the finding. */
  ruleId: string;
  /** Short finding title. */
  title: string;
  /** Detailed description of the problem. */
  description: string;
  /** Severity of the finding. */
  severity: DiagnosticSeverity;
  /** Category of the finding. */
  category: DiagnosticCategory;
  /** Supporting evidence. */
  evidence: DiagnosticEvidence[];
  /** Optional primary file location. */
  location?: FileLocation;
  /** Confidence that the finding is a true positive (0..1). */
  confidence: Confidence;
  /** Whether an automatic or assisted repair is available. */
  repairAvailable: boolean;
  /** Recommended action for the developer. */
  recommendedAction: string;
}

/** Options controlling a scan (future engine). */
export interface ScanOptions {
  /** Directories to exclude in addition to defaults. */
  ignoreDirectories?: string[];
  /** Files to exclude in addition to defaults. */
  ignoreFiles?: string[];
  /** Maximum file size in bytes to consider. */
  maxFileSize?: number;
  /** Restrict scanning to specific categories. */
  categories?: DiagnosticCategory[];
  /** Overall timeout in milliseconds. */
  timeout?: number;
}

/** Aggregate result of a scan (future engine). */
export interface ScanResult {
  /** Findings discovered during the scan. */
  findings: DiagnosticFinding[];
  /** ISO timestamp when the scan completed. */
  scannedAt: string;
  /** Project root the scan ran against. */
  projectPath: string;
  /** Total number of files considered. */
  filesScanned: number;
  /** Whether the scan completed within its timeout. */
  timedOut: boolean;
}
