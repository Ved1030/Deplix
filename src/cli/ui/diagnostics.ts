import { createTheme, getIndicatorChars, getTerminalWidth, wrapText } from "./theme.js";
import type { DiagnosticFinding, DiagnosticSeverity, FileLocation } from "../../types/index.js";

/** Renders a single diagnostic finding. */
export function renderFinding(
  finding: DiagnosticFinding,
  options: { verbose?: boolean; color?: boolean } = {},
): string {
  const { verbose = false, color = true } = options;
  const theme = createTheme();
  const indicators = getIndicatorChars();
  const width = getTerminalWidth();

  const severityStyle = getSeverityStyle(theme, finding.severity, color);
  const severityLabel = severityStyle(finding.severity.toUpperCase());
  const ruleId = color ? theme.muted(`[${finding.ruleId}]`) : `[${finding.ruleId}]`;

  const lines: string[] = [];

  // Header line
  const header = `${severityLabel} ${ruleId} ${finding.title}`;
  lines.push(header);

  // Description
  if (finding.description) {
    const descLines = wrapText(finding.description, width - 4);
    for (const descLine of descLines) {
      lines.push(`  ${descLine}`);
    }
  }

  // Location
  if (finding.location) {
    const loc = formatLocation(finding.location, theme, color);
    lines.push(`  ${indicators.arrowRight} ${loc}`);
  }

  // Category
  const cat = color ? theme.info(finding.category) : finding.category;
  lines.push(`  ${indicators.info} Category: ${cat}`);

  // Evidence
  if (finding.evidence && finding.evidence.length > 0) {
    lines.push(`  ${indicators.info} Evidence:`);
    for (const evidence of finding.evidence) {
      const evLabel = color ? theme.accent(evidence.label) : evidence.label;
      lines.push(`    ${evLabel}: ${evidence.detail}`);
      if (evidence.location) {
        const evLoc = formatLocation(evidence.location, theme, color);
        lines.push(`      ${indicators.arrowRight} ${evLoc}`);
      }
    }
  }

  // Recommended action
  if (finding.recommendedAction) {
    const action = color ? theme.success(finding.recommendedAction) : finding.recommendedAction;
    lines.push(`  ${indicators.check} Recommended: ${action}`);
  }

  // Repair availability
  if (finding.repairAvailable !== undefined) {
    const repairText = finding.repairAvailable
      ? color
        ? theme.success("Repair available")
        : "Repair available"
      : color
        ? theme.muted("No automatic repair")
        : "No automatic repair";
    lines.push(`  ${indicators.info} ${repairText}`);
  }

  // Confidence
  if (finding.confidence !== undefined && verbose) {
    const conf = color
      ? theme.muted(`${Math.round(finding.confidence * 100)}% confidence`)
      : `${Math.round(finding.confidence * 100)}% confidence`;
    lines.push(`  ${indicators.info} ${conf}`);
  }

  return lines.join("\n");
}

function getSeverityStyle(
  theme: ReturnType<typeof createTheme>,
  severity: DiagnosticSeverity,
  color: boolean,
): (text: string) => string {
  if (!color) return (t) => t;
  switch (severity) {
    case "critical":
      return theme.error;
    case "error":
      return theme.error;
    case "warning":
      return theme.warning;
    case "info":
      return theme.info;
  }
}

function formatLocation(
  location: FileLocation,
  theme: ReturnType<typeof createTheme>,
  color: boolean,
): string {
  const file = color ? theme.accent(location.relativePath) : location.relativePath;
  if (location.line !== undefined) {
    const line = color ? theme.muted(String(location.line)) : String(location.line);
    if (location.column !== undefined) {
      const col = color ? theme.muted(String(location.column)) : String(location.column);
      return `${file}:${line}:${col}`;
    }
    return `${file}:${line}`;
  }
  return file;
}

/** Renders a collection of findings grouped by severity. */
export function renderFindings(
  findings: DiagnosticFinding[],
  options: { verbose?: boolean; color?: boolean; groupBySeverity?: boolean } = {},
): string {
  const { verbose = false, color = true, groupBySeverity = true } = options;
  const theme = createTheme();

  if (findings.length === 0) {
    return color ? theme.success("No issues found.") : "No issues found.";
  }

  const lines: string[] = [];

  if (groupBySeverity) {
    const severityOrder: DiagnosticSeverity[] = ["critical", "error", "warning", "info"];

    for (const severity of severityOrder) {
      const severityFindings = findings.filter((f) => f.severity === severity);
      if (severityFindings.length === 0) continue;

      const severityStyle = getSeverityStyle(theme, severity, color);
      lines.push(severityStyle(`\n=== ${severity.toUpperCase()} (${severityFindings.length}) ===`));

      for (const finding of severityFindings) {
        lines.push(renderFinding(finding, { verbose, color }));
        lines.push("");
      }
    }
  } else {
    for (const finding of findings) {
      lines.push(renderFinding(finding, { verbose, color }));
      lines.push("");
    }
  }

  // Summary
  const summary = createSummary(findings, theme, color);
  lines.push(summary);

  return lines.join("\n");
}

function createSummary(
  findings: DiagnosticFinding[],
  theme: ReturnType<typeof createTheme>,
  color: boolean,
): string {
  const counts = {
    critical: findings.filter((f) => f.severity === "critical").length,
    error: findings.filter((f) => f.severity === "error").length,
    warning: findings.filter((f) => f.severity === "warning").length,
    info: findings.filter((f) => f.severity === "info").length,
  };

  const parts: string[] = [];
  if (counts.critical > 0)
    parts.push(
      color ? theme.error(`Critical: ${counts.critical}`) : `Critical: ${counts.critical}`,
    );
  if (counts.error > 0)
    parts.push(color ? theme.error(`Errors: ${counts.error}`) : `Errors: ${counts.error}`);
  if (counts.warning > 0)
    parts.push(
      color ? theme.warning(`Warnings: ${counts.warning}`) : `Warnings: ${counts.warning}`,
    );
  if (counts.info > 0)
    parts.push(color ? theme.info(`Info: ${counts.info}`) : `Info: ${counts.info}`);

  const total = findings.length;
  const totalStr = color ? theme.accent(`Total: ${total}`) : `Total: ${total}`;

  return `\n${totalStr}  |  ${parts.join("  |  ")}`;
}

/** Renders findings in a compact single-line format. */
export function renderFindingsCompact(findings: DiagnosticFinding[], color = true): string {
  const theme = createTheme();

  if (findings.length === 0) {
    return color ? theme.success("No issues found.") : "No issues found.";
  }

  return findings
    .map((f) => {
      const severityStyle = getSeverityStyle(theme, f.severity, color);
      const sev = severityStyle(f.severity.charAt(0).toUpperCase());
      const file = f.location
        ? color
          ? theme.accent(f.location.relativePath)
          : f.location.relativePath
        : "-";
      const msg = f.title.length > 60 ? f.title.slice(0, 57) + "..." : f.title;
      return `${sev} ${file}: ${msg}`;
    })
    .join("\n");
}

/** Creates a finding renderer for JSON output. */
export function createJsonFindingRenderer() {
  return (finding: DiagnosticFinding) => ({
    id: finding.id,
    ruleId: finding.ruleId,
    title: finding.title,
    description: finding.description,
    severity: finding.severity,
    category: finding.category,
    evidence: finding.evidence,
    location: finding.location,
    repairAvailable: finding.repairAvailable,
    confidence: finding.confidence,
    recommendedAction: finding.recommendedAction,
  });
}
