import type { Evidence, FileLocation } from "../types/index.js";

export function createEvidence(
  type: Evidence["type"],
  source: string,
  detail: string,
  detectorId: string,
  location?: FileLocation,
): Evidence {
  const evidence: Evidence = {
    type,
    source,
    detail,
    detectorId,
  };
  if (location !== undefined) {
    evidence.location = location;
  }
  return evidence;
}

export function deduplicateEvidences(evidences: readonly Evidence[]): Evidence[] {
  const seen = new Set<string>();
  const result: Evidence[] = [];

  for (const evidence of evidences) {
    const key = `${evidence.type}:${evidence.source}:${evidence.detail}:${evidence.detectorId}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(evidence);
    }
  }

  return result;
}

export function filterEvidencesByType(
  evidences: readonly Evidence[],
  types: readonly Evidence["type"][],
): Evidence[] {
  return evidences.filter((e) => types.includes(e.type));
}

export function filterEvidencesByDetector(
  evidences: readonly Evidence[],
  detectorId: string,
): Evidence[] {
  return evidences.filter((e) => e.detectorId === detectorId);
}

export function sortEvidencesByConfidence(
  evidences: readonly Evidence[],
  confidenceMap: Map<string, number>,
): Evidence[] {
  return [...evidences].sort((a, b) => {
    const confA = confidenceMap.get(`${a.detectorId}:${a.source}`) ?? 0;
    const confB = confidenceMap.get(`${b.detectorId}:${b.source}`) ?? 0;
    return confB - confA;
  });
}
