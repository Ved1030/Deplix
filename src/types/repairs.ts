/** Repair execution modes. */
export type RepairMode = "basic" | "ai";

/** Options controlling a repair run (future engine). */
export interface RepairOptions {
  /** Mode used to perform repairs. */
  mode: RepairMode;
  /** Only propose changes without applying them. */
  dryRun?: boolean;
  /** Restrict repairs to specific finding ids. */
  findingIds?: string[];
  /** Overall timeout in milliseconds. */
  timeout?: number;
}

/** A single file mutation proposed by a repair. */
export interface FileChange {
  /** Path relative to the project root, using forward slashes. */
  relativePath: string;
  /** Kind of change. */
  kind: "create" | "modify" | "delete";
  /** New content for create/modify changes. */
  content?: string;
  /** Original content for modify/delete changes, when known. */
  originalContent?: string;
}

/** A proposed repair for a single finding. */
export interface RepairProposal {
  /** Identifier of the finding being repaired. */
  findingId: string;
  /** Human-readable summary of the repair. */
  summary: string;
  /** File changes the repair would make. */
  changes: FileChange[];
  /** Whether the repair requires user approval before applying. */
  requiresApproval: boolean;
}

/** Outcome of verifying a repair (future engine). */
export interface VerificationResult {
  /** Whether verification passed. */
  passed: boolean;
  /** Human-readable details about the verification. */
  details: string;
  /** Optional command output captured during verification. */
  output?: string;
}
