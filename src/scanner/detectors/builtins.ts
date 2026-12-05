import type {
  DetectorIdentity,
  DetectorApplicability,
  DetectorContext,
  DetectorResult,
  LanguageDetection,
  FrameworkDetection,
  RuntimeDetection,
  PackageManagerDetection,
  DependencyIntelligence,
  ApplicationIntelligence,
  DatabaseIntelligence,
  EnvironmentIntelligence,
  ContainerIntelligence,
  InfrastructureIntelligence,
  DeploymentIntelligence,
  CicdIntelligence,
} from "../types/index.js";
import { AbstractDetector, globalDetectorRegistry } from "./registry.js";
import {
  aggregateLanguages,
  aggregateFrameworks,
  aggregateRuntimes,
  aggregatePackageManagers,
  aggregateDependencies,
  aggregateDatabases,
  aggregateEnvironment,
  aggregateContainers,
  aggregateInfrastructure,
  aggregateDeployments,
  aggregateCicd,
  aggregateApplications,
  aggregateServices,
  aggregateRelationships,
  aggregateEvidence,
  createProjectIdentity,
} from "../intelligence/aggregator.js";

class IntelligenceAggregatorDetector extends AbstractDetector<{
  languages: LanguageDetection[];
  frameworks: FrameworkDetection[];
  runtimes: RuntimeDetection[];
  packageManagers: PackageManagerDetection[];
  dependencies: DependencyIntelligence[];
  databases: DatabaseIntelligence[];
  environment: EnvironmentIntelligence;
  containers: ContainerIntelligence[];
  infrastructure: InfrastructureIntelligence[];
  deployments: DeploymentIntelligence[];
  cicd: CicdIntelligence[];
  applications: ApplicationIntelligence[];
  services: ReturnType<typeof aggregateServices>;
  relationships: ReturnType<typeof aggregateRelationships>;
  evidence: ReturnType<typeof aggregateEvidence>;
  project: ReturnType<typeof createProjectIdentity>;
}> {
  public readonly identity: DetectorIdentity = {
    id: "intelligence-aggregator",
    name: "Intelligence Aggregator",
    category: "service",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  protected override customApplicabilityCheck(context: DetectorContext): boolean {
    return context.parsedFiles.json.has("package.json");
  }

  public override async detect(context: DetectorContext): Promise<
    DetectorResult<{
      languages: LanguageDetection[];
      frameworks: FrameworkDetection[];
      runtimes: RuntimeDetection[];
      packageManagers: PackageManagerDetection[];
      dependencies: DependencyIntelligence[];
      databases: DatabaseIntelligence[];
      environment: EnvironmentIntelligence;
      containers: ContainerIntelligence[];
      infrastructure: InfrastructureIntelligence[];
      deployments: DeploymentIntelligence[];
      cicd: CicdIntelligence[];
      applications: ApplicationIntelligence[];
      services: ReturnType<typeof aggregateServices>;
      relationships: ReturnType<typeof aggregateRelationships>;
      evidence: ReturnType<typeof aggregateEvidence>;
      project: ReturnType<typeof createProjectIdentity>;
    }>
  > {
    const startTime = Date.now();

    const languages = aggregateLanguages(context.fileInventory, context.parsedFiles);
    const frameworks = aggregateFrameworks(context.fileInventory, context.parsedFiles);
    const runtimes = aggregateRuntimes(context.fileInventory, context.parsedFiles);
    const packageManagers = aggregatePackageManagers(context.fileInventory, context.parsedFiles);
    const dependencies = aggregateDependencies(context.fileInventory, context.parsedFiles);
    const databases = aggregateDatabases(context.fileInventory, context.parsedFiles, dependencies);
    const environment = aggregateEnvironment(context.fileInventory, context.parsedFiles);
    const containers = aggregateContainers(context.fileInventory, context.parsedFiles);
    const infrastructure = aggregateInfrastructure(context.fileInventory, context.parsedFiles);
    const deployments = aggregateDeployments(context.fileInventory, context.parsedFiles);
    const cicd = aggregateCicd(context.fileInventory, context.parsedFiles);
    const project = createProjectIdentity(context.fileInventory, context.parsedFiles);
    const applications = aggregateApplications(
      context.fileInventory,
      context.parsedFiles,
      languages,
      frameworks,
      runtimes,
      packageManagers,
      dependencies,
    );
    const services = aggregateServices(applications, databases, containers, infrastructure);
    const relationships = aggregateRelationships(services, containers);
    const evidence = aggregateEvidence(new Map());

    return this.createResult(
      [
        {
          languages,
          frameworks,
          runtimes,
          packageManagers,
          dependencies,
          databases,
          environment,
          containers,
          infrastructure,
          deployments,
          cicd,
          applications,
          services,
          relationships,
          evidence,
          project,
        },
      ],
      [],
      [],
      Date.now() - startTime,
    );
  }
}

class LanguageDetector extends AbstractDetector<LanguageDetection> {
  public readonly identity: DetectorIdentity = {
    id: "language-detector",
    name: "Language Detector",
    category: "language",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {};

  public async detect(context: DetectorContext): Promise<DetectorResult<LanguageDetection>> {
    const startTime = Date.now();
    const languages = aggregateLanguages(context.fileInventory, context.parsedFiles);
    return this.createResult(languages, [], [], Date.now() - startTime);
  }
}

class FrameworkDetector extends AbstractDetector<FrameworkDetection> {
  public readonly identity: DetectorIdentity = {
    id: "framework-detector",
    name: "Framework Detector",
    category: "framework",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<FrameworkDetection>> {
    const startTime = Date.now();
    const frameworks = aggregateFrameworks(context.fileInventory, context.parsedFiles);
    return this.createResult(frameworks, [], [], Date.now() - startTime);
  }
}

class RuntimeDetector extends AbstractDetector<RuntimeDetection> {
  public readonly identity: DetectorIdentity = {
    id: "runtime-detector",
    name: "Runtime Detector",
    category: "runtime",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<RuntimeDetection>> {
    const startTime = Date.now();
    const runtimes = aggregateRuntimes(context.fileInventory, context.parsedFiles);
    return this.createResult(runtimes, [], [], Date.now() - startTime);
  }
}

class PackageManagerDetector extends AbstractDetector<PackageManagerDetection> {
  public readonly identity: DetectorIdentity = {
    id: "package-manager-detector",
    name: "Package Manager Detector",
    category: "package-manager",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<PackageManagerDetection>> {
    const startTime = Date.now();
    const packageManagers = aggregatePackageManagers(context.fileInventory, context.parsedFiles);
    return this.createResult(packageManagers, [], [], Date.now() - startTime);
  }
}

class DependencyDetector extends AbstractDetector<DependencyIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "dependency-detector",
    name: "Dependency Detector",
    category: "dependency",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<DependencyIntelligence>> {
    const startTime = Date.now();
    const dependencies = aggregateDependencies(context.fileInventory, context.parsedFiles);
    return this.createResult(dependencies, [], [], Date.now() - startTime);
  }
}

class DatabaseDetector extends AbstractDetector<DatabaseIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "database-detector",
    name: "Database Detector",
    category: "database",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredFiles: ["package.json"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<DatabaseIntelligence>> {
    const startTime = Date.now();
    const dependencies = aggregateDependencies(context.fileInventory, context.parsedFiles);
    const databases = aggregateDatabases(context.fileInventory, context.parsedFiles, dependencies);
    return this.createResult(databases, [], [], Date.now() - startTime);
  }
}

class EnvironmentDetector extends AbstractDetector<EnvironmentIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "environment-detector",
    name: "Environment Detector",
    category: "environment",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {};

  public async detect(context: DetectorContext): Promise<DetectorResult<EnvironmentIntelligence>> {
    const startTime = Date.now();
    const environment = aggregateEnvironment(context.fileInventory, context.parsedFiles);
    return this.createResult([environment], [], [], Date.now() - startTime);
  }
}

class ContainerDetector extends AbstractDetector<ContainerIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "container-detector",
    name: "Container Detector",
    category: "container",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {
    requiredExtensions: [".dockerfile"],
  };

  public async detect(context: DetectorContext): Promise<DetectorResult<ContainerIntelligence>> {
    const startTime = Date.now();
    const containers = aggregateContainers(context.fileInventory, context.parsedFiles);
    return this.createResult(containers, [], [], Date.now() - startTime);
  }
}

class InfrastructureDetector extends AbstractDetector<InfrastructureIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "infrastructure-detector",
    name: "Infrastructure Detector",
    category: "infrastructure",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {};

  public async detect(
    context: DetectorContext,
  ): Promise<DetectorResult<InfrastructureIntelligence>> {
    const startTime = Date.now();
    const infrastructure = aggregateInfrastructure(context.fileInventory, context.parsedFiles);
    return this.createResult(infrastructure, [], [], Date.now() - startTime);
  }
}

class DeploymentDetector extends AbstractDetector<DeploymentIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "deployment-detector",
    name: "Deployment Detector",
    category: "deployment",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {};

  public async detect(context: DetectorContext): Promise<DetectorResult<DeploymentIntelligence>> {
    const startTime = Date.now();
    const deployments = aggregateDeployments(context.fileInventory, context.parsedFiles);
    return this.createResult(deployments, [], [], Date.now() - startTime);
  }
}

class CicdDetector extends AbstractDetector<CicdIntelligence> {
  public readonly identity: DetectorIdentity = {
    id: "cicd-detector",
    name: "CI/CD Detector",
    category: "cicd",
    version: "1.0.0",
  };

  public readonly applicability: DetectorApplicability = {};

  public async detect(context: DetectorContext): Promise<DetectorResult<CicdIntelligence>> {
    const startTime = Date.now();
    const cicd = aggregateCicd(context.fileInventory, context.parsedFiles);
    return this.createResult(cicd, [], [], Date.now() - startTime);
  }
}

export function registerBuiltinDetectors(): void {
  globalDetectorRegistry.register(new IntelligenceAggregatorDetector(), 100);
  globalDetectorRegistry.register(new LanguageDetector(), 90);
  globalDetectorRegistry.register(new FrameworkDetector(), 80);
  globalDetectorRegistry.register(new RuntimeDetector(), 70);
  globalDetectorRegistry.register(new PackageManagerDetector(), 60);
  globalDetectorRegistry.register(new DependencyDetector(), 50);
  globalDetectorRegistry.register(new DatabaseDetector(), 40);
  globalDetectorRegistry.register(new EnvironmentDetector(), 30);
  globalDetectorRegistry.register(new ContainerDetector(), 20);
  globalDetectorRegistry.register(new InfrastructureDetector(), 10);
  globalDetectorRegistry.register(new DeploymentDetector(), 5);
  globalDetectorRegistry.register(new CicdDetector(), 1);
}
