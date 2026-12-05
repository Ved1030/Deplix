import { describe, expect, it } from "vitest";
import {
  normalizeIntelligence,
  sortIntelligence,
} from "../../../../src/scanner/intelligence/normalizer.js";
import { confidence as toConfidence } from "../../../../src/scanner/types/index.js";
import type {
  ProjectIntelligence,
  LanguageDetection,
  FrameworkDetection,
  ApplicationIntelligence,
  ServiceIntelligence,
  DependencyIntelligence,
  DatabaseIntelligence,
  InfrastructureIntelligence,
  ContainerIntelligence,
  DeploymentIntelligence,
  CicdIntelligence,
  ServiceRelationship,
  DiscoveryEvidence,
  ScannerWarning,
} from "../../../../src/scanner/types/index.js";

function createBaseIntelligence(overrides: Partial<ProjectIntelligence> = {}): ProjectIntelligence {
  return {
    schemaVersion: "1.0.0",
    project: { name: "test", projectRoot: "/test", hasPackageJson: true },
    scan: {
      schemaVersion: "1.0.0",
      scannedAt: new Date().toISOString(),
      projectRoot: "/test",
      durationMs: 100,
      filesDiscovered: 10,
      filesParsed: 5,
      filesScannedForEnv: 3,
      uniqueFilesInspected: 8,
      filesSkipped: 2,
      directoriesInspected: 4,
      detectorsExecuted: 8,
      detectorsSkipped: 0,
      detectorsTotal: 8,
      detectorFailures: 0,
      bytesRead: 1024,
      completionStatus: "complete",
      partialResults: false,
    },
    languages: [],
    frameworks: [],
    runtimes: [],
    packageManagers: [],
    applications: [],
    services: [],
    dependencies: [],
    databases: [],
    environment: {
      referencedVariables: [],
      declaredVariables: [],
      environmentFiles: [],
      publicPrefixedCount: 0,
      declarationDiscoveryStatus: "not-inspected",
      evidence: [],
    },
    infrastructure: [],
    containers: [],
    deployments: [],
    cicd: [],
    relationships: [],
    evidence: [],
    warnings: [],
    ...overrides,
  };
}

function createLang(
  language: LanguageDetection["language"],
  confidence: number,
  fileCount: number,
): LanguageDetection {
  return {
    language,
    role: "primary",
    confidence: toConfidence(confidence),
    evidence: [],
    fileCount,
    primaryExtensions: [`.${language}`],
  };
}

function createFw(
  framework: FrameworkDetection["framework"],
  confidence: number,
): FrameworkDetection {
  return {
    framework,
    category: "frontend",
    confidence: toConfidence(confidence),
    evidence: [],
    configurationFiles: [],
    entryPoints: [],
  };
}

function createApp(id: string, name: string, confidence: number): ApplicationIntelligence {
  return {
    id,
    name,
    type: "frontend",
    relativePath: ".",
    languages: [],
    frameworks: [],
    declaredPorts: [],
    environmentVariables: [],
    dependencies: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createSvc(id: string, name: string, confidence: number): ServiceIntelligence {
  return {
    id,
    name,
    role: "frontend",
    relativePath: ".",
    languages: [],
    frameworks: [],
    declaredPorts: [],
    environmentVariables: [],
    dependencies: [],
    databases: [],
    caches: [],
    infrastructure: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createDep(
  name: string,
  category: DependencyIntelligence["category"] = "production",
): DependencyIntelligence {
  return {
    name,
    declaredVersion: "1.0.0",
    category,
    manifestPath: "package.json",
    technologyTags: [],
    evidence: [],
    isUsed: true,
  };
}

function createDb(
  id: string,
  technology: DatabaseIntelligence["technology"],
  confidence: number,
): DatabaseIntelligence {
  return {
    id,
    technology,
    category: "relational",
    configurationFiles: [],
    environmentVariables: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createInfra(
  id: string,
  technology: InfrastructureIntelligence["technology"],
  confidence: number,
): InfrastructureIntelligence {
  return {
    id,
    technology,
    category: "reverse-proxy",
    configurationFiles: [],
    services: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createContainer(paths: string[]): ContainerIntelligence {
  return {
    dockerfiles: paths.map((p) => ({
      path: p,
      stages: [],
      baseImages: [],
      exposedPorts: [],
      volumes: [],
      environmentVariables: [],
      buildArgs: [],
      evidence: [],
    })),
    composeFiles: [],
    evidence: [],
  };
}

function createDeploy(id: string, confidence: number): DeploymentIntelligence {
  return {
    id,
    platform: "docker-compose",
    configurationFiles: [],
    environmentVariables: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createCicd(
  id: string,
  provider: CicdIntelligence["provider"],
  confidence: number,
): CicdIntelligence {
  return {
    id,
    provider,
    workflowFiles: [],
    workflows: [],
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createRel(
  id: string,
  source: string,
  target: string,
  confidence: number,
): ServiceRelationship {
  return {
    id,
    sourceServiceId: source,
    targetServiceId: target,
    type: "depends-on",
    evidence: [],
    confidence: toConfidence(confidence),
  };
}

function createEvidence(id: string): DiscoveryEvidence {
  return {
    detectorId: id,
    category: "language",
    evidences: [],
    timestamp: new Date().toISOString(),
  };
}

function createWarning(code: string, message: string): ScannerWarning {
  return { code, message, detectorId: "test" };
}

describe("normalizer.ts", () => {
  describe("normalizeIntelligence", () => {
    it("deduplicates languages by name keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        languages: [
          createLang("typescript", 0.8, 5),
          createLang("typescript", 0.9, 3),
          createLang("javascript", 0.7, 2),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.languages).toHaveLength(2);
      const ts = result.languages.find((l) => l.language === "typescript");
      expect(ts?.confidence).toBe(0.9);
    });

    it("sorts languages by fileCount descending", () => {
      const intelligence = createBaseIntelligence({
        languages: [
          createLang("typescript", 0.8, 3),
          createLang("javascript", 0.9, 10),
          createLang("python", 0.5, 5),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.languages[0]?.language).toBe("javascript");
      expect(result.languages[1]?.language).toBe("python");
      expect(result.languages[2]?.language).toBe("typescript");
    });

    it("deduplicates frameworks by name keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        frameworks: [createFw("react", 0.8), createFw("react", 0.9), createFw("vue", 0.7)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.frameworks).toHaveLength(2);
      const react = result.frameworks.find((f) => f.framework === "react");
      expect(react?.confidence).toBe(0.9);
    });

    it("sorts frameworks by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        frameworks: [createFw("react", 0.7), createFw("vue", 0.9), createFw("svelte", 0.5)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.frameworks[0]?.framework).toBe("vue");
      expect(result.frameworks[1]?.framework).toBe("react");
      expect(result.frameworks[2]?.framework).toBe("svelte");
    });

    it("deduplicates applications by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        applications: [createApp("app1", "App 1", 0.7), createApp("app1", "App 1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.applications).toHaveLength(1);
      expect(result.applications[0]?.confidence).toBe(0.9);
    });

    it("deduplicates services by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        services: [createSvc("svc1", "Service 1", 0.7), createSvc("svc1", "Service 1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.services).toHaveLength(1);
      expect(result.services[0]?.confidence).toBe(0.9);
    });

    it("deduplicates dependencies by name:category:manifestPath", () => {
      const intelligence = createBaseIntelligence({
        dependencies: [
          createDep("lodash", "production"),
          createDep("lodash", "production"),
          createDep("lodash", "development"),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.dependencies).toHaveLength(2);
      const prod = result.dependencies.find((d) => d.category === "production");
      const dev = result.dependencies.find((d) => d.category === "development");
      expect(prod).toBeDefined();
      expect(dev).toBeDefined();
    });

    it("deduplicates databases by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        databases: [createDb("db1", "postgresql", 0.7), createDb("db1", "postgresql", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.databases).toHaveLength(1);
      expect(result.databases[0]?.confidence).toBe(0.9);
    });

    it("deduplicates infrastructure by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        infrastructure: [createInfra("infra1", "nginx", 0.7), createInfra("infra1", "nginx", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.infrastructure).toHaveLength(1);
      expect(result.infrastructure[0]?.confidence).toBe(0.9);
    });

    it("deduplicates containers by dockerfile paths", () => {
      const intelligence = createBaseIntelligence({
        containers: [createContainer(["Dockerfile"]), createContainer(["Dockerfile"])],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.containers).toHaveLength(1);
    });

    it("deduplicates deployments by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        deployments: [createDeploy("deploy1", 0.7), createDeploy("deploy1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.deployments).toHaveLength(1);
      expect(result.deployments[0]?.confidence).toBe(0.9);
    });

    it("deduplicates cicd by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        cicd: [
          createCicd("cicd1", "github-actions", 0.7),
          createCicd("cicd1", "github-actions", 0.9),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.cicd).toHaveLength(1);
      expect(result.cicd[0]?.confidence).toBe(0.9);
    });

    it("deduplicates relationships by id keeping highest confidence", () => {
      const intelligence = createBaseIntelligence({
        relationships: [
          createRel("rel1", "svc1", "svc2", 0.7),
          createRel("rel1", "svc1", "svc2", 0.9),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.relationships).toHaveLength(1);
      expect(result.relationships[0]?.confidence).toBe(0.9);
    });

    it("deduplicates evidence by detectorId", () => {
      const intelligence = createBaseIntelligence({
        evidence: [createEvidence("detector1"), createEvidence("detector1")],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.evidence).toHaveLength(1);
    });

    it("deduplicates warnings by code:message:detectorId:filePath", () => {
      const intelligence = createBaseIntelligence({
        warnings: [
          createWarning("CODE1", "Message 1"),
          createWarning("CODE1", "Message 1"),
          createWarning("CODE2", "Message 2"),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.warnings).toHaveLength(2);
    });

    it("preserves other fields unchanged", () => {
      const intelligence = createBaseIntelligence({
        project: { name: "test", projectRoot: "/test", hasPackageJson: true },
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.project).toEqual(intelligence.project);
      expect(result.scan).toEqual(intelligence.scan);
    });

    it("handles empty arrays", () => {
      const intelligence = createBaseIntelligence();

      const result = normalizeIntelligence(intelligence);

      expect(result.languages).toHaveLength(0);
      expect(result.frameworks).toHaveLength(0);
      expect(result.applications).toHaveLength(0);
      expect(result.services).toHaveLength(0);
      expect(result.dependencies).toHaveLength(0);
      expect(result.databases).toHaveLength(0);
      expect(result.infrastructure).toHaveLength(0);
      expect(result.containers).toHaveLength(0);
      expect(result.deployments).toHaveLength(0);
      expect(result.cicd).toHaveLength(0);
      expect(result.relationships).toHaveLength(0);
      expect(result.evidence).toHaveLength(0);
      expect(result.warnings).toHaveLength(0);
    });
  });

  describe("sortIntelligence", () => {
    it("sorts languages by fileCount descending", () => {
      const intelligence = createBaseIntelligence({
        languages: [
          createLang("typescript", 0.8, 3),
          createLang("javascript", 0.9, 10),
          createLang("python", 0.5, 5),
        ],
      });

      const result = sortIntelligence(intelligence);

      expect(result.languages[0]?.language).toBe("javascript");
      expect(result.languages[1]?.language).toBe("python");
      expect(result.languages[2]?.language).toBe("typescript");
    });

    it("sorts frameworks by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        frameworks: [createFw("react", 0.7), createFw("vue", 0.9), createFw("svelte", 0.5)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.frameworks[0]?.framework).toBe("vue");
      expect(result.frameworks[1]?.framework).toBe("react");
      expect(result.frameworks[2]?.framework).toBe("svelte");
    });

    it("sorts runtimes by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        runtimes: [
          {
            runtime: "node",
            version: "20",
            confidence: toConfidence(0.7),
            evidence: [],
            configurationFiles: [],
            declaredIn: [],
          },
          {
            runtime: "bun",
            version: "1.0",
            confidence: toConfidence(0.9),
            evidence: [],
            configurationFiles: [],
            declaredIn: [],
          },
        ],
      });

      const result = sortIntelligence(intelligence);

      expect(result.runtimes[0]?.runtime).toBe("bun");
      expect(result.runtimes[1]?.runtime).toBe("node");
    });

    it("sorts package managers by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        packageManagers: [
          {
            name: "npm",
            confidence: toConfidence(0.7),
            evidence: [],
            lockfilePath: "package-lock.json",
          },
          {
            name: "pnpm",
            confidence: toConfidence(0.9),
            evidence: [],
            lockfilePath: "pnpm-lock.yaml",
          },
        ],
      });

      const result = sortIntelligence(intelligence);

      expect(result.packageManagers[0]?.name).toBe("pnpm");
      expect(result.packageManagers[1]?.name).toBe("npm");
    });

    it("sorts applications by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        applications: [createApp("app1", "App 1", 0.7), createApp("app2", "App 2", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.applications[0]?.id).toBe("app2");
      expect(result.applications[1]?.id).toBe("app1");
    });

    it("sorts services by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        services: [createSvc("svc1", "Service 1", 0.7), createSvc("svc2", "Service 2", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.services[0]?.id).toBe("svc2");
      expect(result.services[1]?.id).toBe("svc1");
    });

    it("sorts dependencies by name ascending", () => {
      const intelligence = createBaseIntelligence({
        dependencies: [createDep("zod"), createDep("axios"), createDep("lodash")],
      });

      const result = sortIntelligence(intelligence);

      expect(result.dependencies[0]?.name).toBe("axios");
      expect(result.dependencies[1]?.name).toBe("lodash");
      expect(result.dependencies[2]?.name).toBe("zod");
    });

    it("sorts databases by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        databases: [createDb("db1", "postgresql", 0.7), createDb("db2", "mysql", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.databases[0]?.id).toBe("db2");
      expect(result.databases[1]?.id).toBe("db1");
    });

    it("sorts infrastructure by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        infrastructure: [createInfra("infra1", "nginx", 0.7), createInfra("infra2", "apache", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.infrastructure[0]?.id).toBe("infra2");
      expect(result.infrastructure[1]?.id).toBe("infra1");
    });

    it("sorts deployments by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        deployments: [createDeploy("deploy1", 0.7), createDeploy("deploy2", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.deployments[0]?.id).toBe("deploy2");
      expect(result.deployments[1]?.id).toBe("deploy1");
    });

    it("sorts cicd by confidence descending", () => {
      const intelligence = createBaseIntelligence({
        cicd: [createCicd("cicd1", "github-actions", 0.7), createCicd("cicd2", "gitlab-ci", 0.9)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.cicd[0]?.id).toBe("cicd2");
      expect(result.cicd[1]?.id).toBe("cicd1");
    });

    it("sorts relationships by id ascending", () => {
      const intelligence = createBaseIntelligence({
        relationships: [createRel("rel-c", "a", "b", 0.5), createRel("rel-a", "a", "b", 0.5)],
      });

      const result = sortIntelligence(intelligence);

      expect(result.relationships[0]?.id).toBe("rel-a");
      expect(result.relationships[1]?.id).toBe("rel-c");
    });

    it("sorts evidence by detectorId ascending", () => {
      const intelligence = createBaseIntelligence({
        evidence: [createEvidence("detector-z"), createEvidence("detector-a")],
      });

      const result = sortIntelligence(intelligence);

      expect(result.evidence[0]?.detectorId).toBe("detector-a");
      expect(result.evidence[1]?.detectorId).toBe("detector-z");
    });

    it("sorts warnings by code ascending", () => {
      const intelligence = createBaseIntelligence({
        warnings: [createWarning("ZCODE", "msg"), createWarning("ACODE", "msg")],
      });

      const result = sortIntelligence(intelligence);

      expect(result.warnings[0]?.code).toBe("ACODE");
      expect(result.warnings[1]?.code).toBe("ZCODE");
    });

    it("does not mutate original intelligence", () => {
      const intelligence = createBaseIntelligence({
        languages: [createLang("typescript", 0.8, 3)],
        frameworks: [createFw("react", 0.9)],
      });
      const originalLangOrder = [...intelligence.languages];
      const originalFwOrder = [...intelligence.frameworks];

      sortIntelligence(intelligence);

      expect(intelligence.languages).toEqual(originalLangOrder);
      expect(intelligence.frameworks).toEqual(originalFwOrder);
    });
  });

  describe("deduplication edge cases", () => {
    it("deduplicates languages keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        languages: [
          createLang("typescript", 0.7, 5),
          createLang("typescript", 0.9, 10),
          createLang("javascript", 0.8, 3),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      const tsLang = result.languages.find((l) => l.language === "typescript");
      expect(tsLang).toBeDefined();
      expect(tsLang?.confidence).toBe(0.9);
      expect(tsLang?.fileCount).toBe(10);
    });

    it("deduplicates frameworks keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        frameworks: [createFw("react", 0.7), createFw("react", 0.9), createFw("vue", 0.8)],
      });

      const result = normalizeIntelligence(intelligence);

      const reactFw = result.frameworks.find((f) => f.framework === "react");
      expect(reactFw).toBeDefined();
      expect(reactFw?.confidence).toBe(0.9);
    });

    it("deduplicates applications keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        applications: [createApp("app1", "App 1", 0.7), createApp("app1", "App 1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.applications).toHaveLength(1);
      expect(result.applications[0]?.confidence).toBe(0.9);
    });

    it("deduplicates services keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        services: [createSvc("svc1", "Service 1", 0.7), createSvc("svc1", "Service 1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.services).toHaveLength(1);
      expect(result.services[0]?.confidence).toBe(0.9);
    });

    it("deduplicates dependencies by name:category:manifestPath", () => {
      const intelligence = createBaseIntelligence({
        dependencies: [
          {
            name: "lodash",
            declaredVersion: "1.0.0",
            category: "production",
            manifestPath: "package.json",
            technologyTags: [],
            evidence: [],
            isUsed: true,
          },
          {
            name: "lodash",
            declaredVersion: "1.0.0",
            category: "development",
            manifestPath: "package.json",
            technologyTags: [],
            evidence: [],
            isUsed: true,
          },
          {
            name: "lodash",
            declaredVersion: "1.0.0",
            category: "production",
            manifestPath: "apps/backend/package.json",
            technologyTags: [],
            evidence: [],
            isUsed: true,
          },
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.dependencies).toHaveLength(3);
    });

    it("deduplicates databases keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        databases: [createDb("db1", "postgresql", 0.7), createDb("db1", "postgresql", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.databases).toHaveLength(1);
      expect(result.databases[0]?.confidence).toBe(0.9);
    });

    it("deduplicates infrastructure keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        infrastructure: [createInfra("infra1", "nginx", 0.7), createInfra("infra1", "nginx", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.infrastructure).toHaveLength(1);
      expect(result.infrastructure[0]?.confidence).toBe(0.9);
    });

    it("deduplicates containers by dockerfile paths", () => {
      const intelligence = createBaseIntelligence({
        containers: [
          createContainer(["Dockerfile"]),
          createContainer(["Dockerfile"]),
          createContainer(["Dockerfile.prod"]),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.containers).toHaveLength(2);
    });

    it("deduplicates deployments keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        deployments: [createDeploy("deploy1", 0.7), createDeploy("deploy1", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.deployments).toHaveLength(1);
      expect(result.deployments[0]?.confidence).toBe(0.9);
    });

    it("deduplicates cicd keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        cicd: [
          createCicd("cicd1", "github-actions", 0.7),
          createCicd("cicd1", "github-actions", 0.9),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.cicd).toHaveLength(1);
      expect(result.cicd[0]?.confidence).toBe(0.9);
    });

    it("deduplicates relationships keeping higher confidence", () => {
      const intelligence = createBaseIntelligence({
        relationships: [createRel("rel-1", "a", "b", 0.7), createRel("rel-1", "a", "b", 0.9)],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.relationships).toHaveLength(1);
      expect(result.relationships[0]?.confidence).toBe(0.9);
    });

    it("deduplicates evidence by detectorId", () => {
      const intelligence = createBaseIntelligence({
        evidence: [createEvidence("detector-1"), createEvidence("detector-1")],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.evidence).toHaveLength(1);
    });

    it("deduplicates warnings by code:message:detectorId:filePath", () => {
      const intelligence = createBaseIntelligence({
        warnings: [
          createWarning("CODE1", "Message 1"),
          createWarning("CODE1", "Message 1"),
          createWarning("CODE2", "Message 2"),
        ],
      });

      const result = normalizeIntelligence(intelligence);

      expect(result.warnings).toHaveLength(2);
    });

    it("handles empty arrays in normalizeIntelligence", () => {
      const intelligence = createBaseIntelligence({});

      const result = normalizeIntelligence(intelligence);

      expect(result.languages).toEqual([]);
      expect(result.frameworks).toEqual([]);
      expect(result.applications).toEqual([]);
      expect(result.services).toEqual([]);
      expect(result.dependencies).toEqual([]);
      expect(result.databases).toEqual([]);
      expect(result.infrastructure).toEqual([]);
      expect(result.containers).toEqual([]);
      expect(result.deployments).toEqual([]);
      expect(result.cicd).toEqual([]);
      expect(result.relationships).toEqual([]);
      expect(result.evidence).toEqual([]);
      expect(result.warnings).toEqual([]);
    });
  });
});
