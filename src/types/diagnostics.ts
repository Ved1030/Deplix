/** Diagnostic severity levels, ordered from most to least urgent. */
export type DiagnosticSeverity = "critical" | "error" | "warning" | "info";

/** High-level diagnostic categories. Extensible as rules are added. */
export type DiagnosticCategory =
  | "frontend"
  | "backend"
  | "database"
  | "network"
  | "container"
  | "server"
  | "infrastructure"
  | "configuration"
  | "security"
  | "performance"
  | "environment"
  | "dependencies"
  | "runtime"
  | "build"
  | "docker"
  | "proxy"
  | "deployment"
  | "cicd"
  | "other";
