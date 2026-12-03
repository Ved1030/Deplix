export type { DiagnosticCategory, DiagnosticSeverity } from "./diagnostics.js";
export type {
  Confidence,
  DiagnosticEvidence,
  DiagnosticFinding,
  DiagnosticRuleMetadata,
  FileLocation,
  ScanOptions,
  ScanResult,
} from "./findings.js";
export type {
  FileChange,
  RepairMode,
  RepairOptions,
  RepairProposal,
  VerificationResult,
} from "./repairs.js";
export type { AiProviderConfig, AiProviderId, PermissionRequest } from "./ai.js";
export type {
  DeplixConfig,
  DeplixOptions,
  DiagnosticSettings,
  LoggingConfig,
  LogLevel,
  PartialDeepConfig,
  PermissionSettings,
  RepairSettings,
} from "./config.js";
export type { FrameworkInfo, ProjectArchitecture, ProjectInfo } from "./project.js";
