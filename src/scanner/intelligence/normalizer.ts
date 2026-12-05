import type {
  ProjectIntelligence,
  ServiceIntelligence,
  LanguageDetection,
  FrameworkDetection,
  DependencyIntelligence,
  ApplicationIntelligence,
  DatabaseIntelligence,
  InfrastructureIntelligence,
  ContainerIntelligence,
  DeploymentIntelligence,
  CicdIntelligence,
  ServiceRelationship,
  DiscoveryEvidence,
  ScannerWarning,
} from "../types/index.js";

export function normalizeIntelligence(intelligence: ProjectIntelligence): ProjectIntelligence {
  return {
    ...intelligence,
    languages: deduplicateLanguages(intelligence.languages),
    frameworks: deduplicateFrameworks(intelligence.frameworks),
    applications: deduplicateApplications(intelligence.applications),
    services: deduplicateServices(intelligence.services),
    dependencies: deduplicateDependencies(intelligence.dependencies),
    databases: deduplicateDatabases(intelligence.databases),
    infrastructure: deduplicateInfrastructure(intelligence.infrastructure),
    containers: deduplicateContainers(intelligence.containers),
    deployments: deduplicateDeployments(intelligence.deployments),
    cicd: deduplicateCicd(intelligence.cicd),
    relationships: deduplicateRelationships(intelligence.relationships),
    evidence: deduplicateEvidence(intelligence.evidence),
    warnings: deduplicateWarnings(intelligence.warnings),
  };
}

function deduplicateLanguages(languages: readonly LanguageDetection[]): LanguageDetection[] {
  const map = new Map<string, LanguageDetection>();
  for (const lang of languages) {
    const existing = map.get(lang.language);
    if (!existing || lang.confidence > existing.confidence) {
      map.set(lang.language, lang);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.fileCount - a.fileCount);
}

function deduplicateFrameworks(frameworks: readonly FrameworkDetection[]): FrameworkDetection[] {
  const map = new Map<string, FrameworkDetection>();
  for (const fw of frameworks) {
    const existing = map.get(fw.framework);
    if (!existing || fw.confidence > existing.confidence) {
      map.set(fw.framework, fw);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.confidence - a.confidence);
}

function deduplicateApplications(
  apps: readonly ApplicationIntelligence[],
): ApplicationIntelligence[] {
  const map = new Map<string, ApplicationIntelligence>();
  for (const app of apps) {
    const existing = map.get(app.id);
    if (!existing || app.confidence > existing.confidence) {
      map.set(app.id, app);
    }
  }
  return Array.from(map.values());
}

function deduplicateServices(services: readonly ServiceIntelligence[]): ServiceIntelligence[] {
  const map = new Map<string, ServiceIntelligence>();
  for (const svc of services) {
    const existing = map.get(svc.id);
    if (!existing || svc.confidence > existing.confidence) {
      map.set(svc.id, svc);
    }
  }
  return Array.from(map.values());
}

function deduplicateDependencies(
  deps: readonly DependencyIntelligence[],
): DependencyIntelligence[] {
  const map = new Map<string, DependencyIntelligence>();
  for (const dep of deps) {
    const key = `${dep.name}:${dep.category}:${dep.manifestPath}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, dep);
    }
  }
  return Array.from(map.values());
}

function deduplicateDatabases(dbs: readonly DatabaseIntelligence[]): DatabaseIntelligence[] {
  const map = new Map<string, DatabaseIntelligence>();
  for (const db of dbs) {
    const existing = map.get(db.id);
    if (!existing || db.confidence > existing.confidence) {
      map.set(db.id, db);
    }
  }
  return Array.from(map.values());
}

function deduplicateInfrastructure(
  infra: readonly InfrastructureIntelligence[],
): InfrastructureIntelligence[] {
  const map = new Map<string, InfrastructureIntelligence>();
  for (const item of infra) {
    const existing = map.get(item.id);
    if (!existing || item.confidence > existing.confidence) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function deduplicateContainers(
  containers: readonly ContainerIntelligence[],
): ContainerIntelligence[] {
  const map = new Map<string, ContainerIntelligence>();
  for (const container of containers) {
    const key = container.dockerfiles.map((d) => d.path).join(",");
    const existing = map.get(key);
    if (!existing) {
      map.set(key, container);
    }
  }
  return Array.from(map.values());
}

function deduplicateDeployments(
  deployments: readonly DeploymentIntelligence[],
): DeploymentIntelligence[] {
  const map = new Map<string, DeploymentIntelligence>();
  for (const dep of deployments) {
    const existing = map.get(dep.id);
    if (!existing || dep.confidence > existing.confidence) {
      map.set(dep.id, dep);
    }
  }
  return Array.from(map.values());
}

function deduplicateCicd(cicd: readonly CicdIntelligence[]): CicdIntelligence[] {
  const map = new Map<string, CicdIntelligence>();
  for (const item of cicd) {
    const existing = map.get(item.id);
    if (!existing || item.confidence > existing.confidence) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function deduplicateRelationships(rels: readonly ServiceRelationship[]): ServiceRelationship[] {
  const map = new Map<string, ServiceRelationship>();
  for (const rel of rels) {
    const existing = map.get(rel.id);
    if (!existing || rel.confidence > existing.confidence) {
      map.set(rel.id, rel);
    }
  }
  return Array.from(map.values());
}

function deduplicateEvidence(evidence: readonly DiscoveryEvidence[]): DiscoveryEvidence[] {
  const map = new Map<string, DiscoveryEvidence>();
  for (const item of evidence) {
    const existing = map.get(item.detectorId);
    if (!existing) {
      map.set(item.detectorId, item);
    }
  }
  return Array.from(map.values());
}

function deduplicateWarnings(warnings: readonly ScannerWarning[]): ScannerWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = `${w.code}:${w.message}:${w.detectorId}:${w.filePath}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function sortIntelligence(intelligence: ProjectIntelligence): ProjectIntelligence {
  return {
    ...intelligence,
    languages: [...intelligence.languages].sort((a, b) => b.fileCount - a.fileCount),
    frameworks: [...intelligence.frameworks].sort((a, b) => b.confidence - a.confidence),
    runtimes: [...intelligence.runtimes].sort((a, b) => b.confidence - a.confidence),
    packageManagers: [...intelligence.packageManagers].sort((a, b) => b.confidence - a.confidence),
    applications: [...intelligence.applications].sort((a, b) => b.confidence - a.confidence),
    services: [...intelligence.services].sort((a, b) => b.confidence - a.confidence),
    dependencies: [...intelligence.dependencies].sort((a, b) => a.name.localeCompare(b.name)),
    databases: [...intelligence.databases].sort((a, b) => b.confidence - a.confidence),
    infrastructure: [...intelligence.infrastructure].sort((a, b) => b.confidence - a.confidence),
    containers: [...intelligence.containers],
    deployments: [...intelligence.deployments].sort((a, b) => b.confidence - a.confidence),
    cicd: [...intelligence.cicd].sort((a, b) => b.confidence - a.confidence),
    relationships: [...intelligence.relationships].sort((a, b) => a.id.localeCompare(b.id)),
    evidence: [...intelligence.evidence].sort((a, b) => a.detectorId.localeCompare(b.detectorId)),
    warnings: [...intelligence.warnings].sort((a, b) => a.code.localeCompare(b.code)),
  };
}
