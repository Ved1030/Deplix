import type { Confidence, Evidence } from "../types/index.js";

export function calculateConfidence(evidences: readonly Evidence[]): Confidence {
  if (evidences.length === 0) return 0 as Confidence;

  let score = 0;
  const weights: Record<Evidence["type"], number> = {
    "file-extension": 0.1,
    "manifest-field": 0.3,
    dependency: 0.25,
    "config-file": 0.3,
    "source-import": 0.2,
    "directory-structure": 0.15,
    "script-command": 0.2,
    "lockfile-entry": 0.25,
    "env-reference": 0.15,
    "docker-instruction": 0.3,
    "compose-service": 0.3,
    "workspaces-field": 0.25,
    "package-manager-field": 0.2,
    "engine-field": 0.25,
    "build-output": 0.15,
    "static-analysis": 0.2,
  };

  for (const evidence of evidences) {
    score += weights[evidence.type] ?? 0.1;
  }

  const normalized = Math.min(score / evidences.length, 1);
  return (Math.round(normalized * 100) / 100) as Confidence;
}

export function combineConfidences(confidences: readonly Confidence[]): Confidence {
  if (confidences.length === 0) return 0 as Confidence;
  const sum = confidences.reduce((acc, c) => acc + c, 0);
  return (sum / confidences.length) as Confidence;
}

export function confidenceToLabel(confidence: Confidence): "high" | "medium" | "low" {
  if (confidence >= 0.7) return "high";
  if (confidence >= 0.4) return "medium";
  return "low";
}
