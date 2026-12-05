import path from "node:path";
import { lstat, readdir, readFile } from "node:fs/promises";
import type {
  FileInventory,
  FileMetadata,
  ParsedFileCache,
  ApplicationIntelligence,
  LanguageDetection,
  FrameworkDetection,
  RuntimeDetection,
  DependencyIntelligence,
  Evidence,
  Confidence,
} from "../types/index.js";
import { createEvidence } from "../intelligence/evidence.js";
import { calculateConfidence } from "../intelligence/confidence.js";
import {
  aggregateLanguages,
  aggregateFrameworks,
  aggregateRuntimes,
  aggregatePackageManagers,
  aggregateDependencies,
  aggregateEnvironment,
  aggregateContainers,
  aggregateDeployments,
  createApplicationIntelligence,
  inferApplicationType,
  inferBuildOutputDir,
  toPackageManagerInfo,
} from "../intelligence/aggregator.js";

export interface DiscoveredApplication {
  id: string;
  name: string;
  relativePath: string;
  manifestPaths: string[];
  manifestTypes: ManifestType[];
}

export type ManifestType =
  | "package.json"
  | "pyproject.toml"
  | "requirements.txt"
  | "go.mod"
  | "Cargo.toml"
  | "pom.xml"
  | "build.gradle"
  | "build.gradle.kts"
  | "composer.json"
  | "pubspec.yaml";

interface WorkspaceConfig {
  packageManager: "npm" | "pnpm" | "yarn";
  workspaceRoot: string;
  workspacePaths: string[];
}

const MANIFEST_FILES: ManifestType[] = [
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "composer.json",
  "pubspec.yaml",
];

const MONOREPO_CONFIG_FILES = [
  "pnpm-workspace.yaml",
  "yarn.workspaces",
  "turbo.json",
  "nx.json",
  "lerna.json",
  "rush.json",
  "workspace.json",
];

const COMMON_APP_DIRS = [
  "apps",
  "packages",
  "services",
  "workers",
  "frontend",
  "backend",
  "client",
  "server",
  "web",
  "api",
  "admin",
  "mobile",
  "desktop",
];

function generateApplicationId(relativePath: string): string {
  if (relativePath === "." || relativePath === "") {
    return "root";
  }
  return relativePath.replace(/[/\\]/g, "-").replace(/[^a-zA-Z0-9-]/g, "");
}

function generateApplicationName(
  relativePath: string,
  manifest: Record<string, unknown> | undefined,
): string {
  if (manifest && typeof manifest["name"] === "string" && manifest["name"].length > 0) {
    return String(manifest["name"]);
  }
  if (relativePath === "." || relativePath === "") {
    return "root";
  }
  const parts = relativePath.split(/[/\\]/);
  return parts[parts.length - 1] || "unknown";
}

async function readManifestFile(
  absolutePath: string,
  manifestType: ManifestType,
): Promise<Record<string, unknown> | undefined> {
  try {
    const content = await readFile(absolutePath, "utf8");
    switch (manifestType) {
      case "package.json":
      case "pyproject.toml":
      case "composer.json":
      case "pubspec.yaml":
        return JSON.parse(content) as Record<string, unknown>;
      case "requirements.txt":
        return {
          dependencies: content.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#")),
        };
      case "go.mod":
        return { module: content.split(/\r?\n/)[0]?.replace("module ", "").trim() };
      case "Cargo.toml":
        return { package: { name: content.match(/name\s*=\s*"([^"]+)"/)?.[1] } };
      case "pom.xml": {
        const artifactMatch = content.match(/<artifactId>([^<]+)<\/artifactId>/);
        return artifactMatch ? { artifactId: artifactMatch[1] } : undefined;
      }
      case "build.gradle":
      case "build.gradle.kts":
        return { gradle: content };
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

async function detectWorkspaceConfig(
  projectRoot: string,
  inventory: FileInventory,
): Promise<WorkspaceConfig | null> {
  const pnpmWorkspace = inventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "pnpm-workspace.yaml",
  );
  if (pnpmWorkspace) {
    try {
      const yaml = await import("yaml");
      const content = await readFile(pnpmWorkspace.absolutePath, "utf8");
      const parsed = yaml.parse(content);
      if (parsed && Array.isArray(parsed.packages)) {
        return {
          packageManager: "pnpm",
          workspaceRoot: projectRoot,
          workspacePaths: parsed.packages,
        };
      }
    } catch {
      // Ignore parse errors
    }
  }

  const yarnWorkspaces = inventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "package.json",
  );
  if (yarnWorkspaces) {
    try {
      const content = await readFile(yarnWorkspaces.absolutePath, "utf8");
      const parsed = JSON.parse(content);
      if (parsed.workspaces && Array.isArray(parsed.workspaces.packages)) {
        return {
          packageManager: "yarn",
          workspaceRoot: projectRoot,
          workspacePaths: parsed.workspaces.packages,
        };
      }
      if (parsed.workspaces && Array.isArray(parsed.workspaces)) {
        return {
          packageManager: "yarn",
          workspaceRoot: projectRoot,
          workspacePaths: parsed.workspaces,
        };
      }
    } catch {
      // Ignore parse errors
    }
  }

  const npmWorkspaces = inventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "package.json",
  );
  if (npmWorkspaces) {
    try {
      const content = await readFile(npmWorkspaces.absolutePath, "utf8");
      const parsed = JSON.parse(content);
      if (parsed.workspaces && Array.isArray(parsed.workspaces)) {
        return {
          packageManager: "npm",
          workspaceRoot: projectRoot,
          workspacePaths: parsed.workspaces,
        };
      }
    } catch {
      // Ignore parse errors
    }
  }

  return null;
}

async function findApplicationRoots(
  projectRoot: string,
  inventory: FileInventory,
  workspaceConfig: WorkspaceConfig | null,
): Promise<DiscoveredApplication[]> {
  const applications: DiscoveredApplication[] = [];
  const seenPaths = new Set<string>();

  const addApplication = async (
    relativePath: string,
    manifestType: ManifestType,
  ): Promise<void> => {
    if (seenPaths.has(relativePath)) return;
    seenPaths.add(relativePath);

    const absolutePath = path.join(projectRoot, relativePath, manifestType);
    const manifest = await readManifestFile(absolutePath, manifestType);
    const name = generateApplicationName(relativePath, manifest);
    const id = generateApplicationId(relativePath);

    applications.push({
      id,
      name,
      relativePath,
      manifestPaths: [path.posix.join(relativePath, manifestType)],
      manifestTypes: [manifestType],
    });
  };

  if (workspaceConfig) {
    for (const wsPath of workspaceConfig.workspacePaths) {
      const expandedPaths = await expandWorkspacePatterns(projectRoot, wsPath.replace(/\\/g, "/"));
      for (const expanded of expandedPaths) {
        for (const manifestType of MANIFEST_FILES) {
          const manifestPath = path.join(expanded, manifestType);
          const absolutePath = path.join(projectRoot, manifestPath);
          try {
            await lstat(absolutePath);
            await addApplication(expanded, manifestType);
            break;
          } catch {
            // Manifest not found, try next type
          }
        }
      }
    }
  } else {
    const rootManifests = inventory.entries.filter(
      (e) => !e.isDirectory && MANIFEST_FILES.includes(e.relativePath as ManifestType),
    );
    for (const rootManifest of rootManifests) {
      await addApplication(".", rootManifest.relativePath as ManifestType);
    }

    for (const dirName of COMMON_APP_DIRS) {
      const dirEntries = inventory.entries.filter(
        (e) => e.isDirectory && e.relativePath === dirName,
      );
      for (const dirEntry of dirEntries) {
        // Check for manifests directly in the common app directory
        for (const manifestType of MANIFEST_FILES) {
          const manifestPath = path.join(dirEntry.relativePath, manifestType);
          const absolutePath = path.join(projectRoot, manifestPath);
          try {
            await lstat(absolutePath);
            await addApplication(dirEntry.relativePath, manifestType);
            break;
          } catch {
            // Continue
          }
        }

        const subDirs = inventory.entries.filter(
          (e) =>
            e.isDirectory &&
            e.relativePath.startsWith(`${dirEntry.relativePath}/`) &&
            !e.relativePath.substring(dirEntry.relativePath.length + 1).includes("/"),
        );
        for (const subDir of subDirs) {
          for (const manifestType of MANIFEST_FILES) {
            const manifestPath = path.join(subDir.relativePath, manifestType);
            const absolutePath = path.join(projectRoot, manifestPath);
            try {
              await lstat(absolutePath);
              await addApplication(subDir.relativePath, manifestType);
              break;
            } catch {
              // Continue
            }
          }
        }
      }
    }

    for (const entry of inventory.entries) {
      if (
        !entry.isDirectory &&
        MANIFEST_FILES.includes(entry.relativePath as ManifestType) &&
        entry.relativePath.includes("/")
      ) {
        const dir = path.dirname(entry.relativePath);
        if (!seenPaths.has(dir) && dir !== ".") {
          await addApplication(dir, entry.relativePath as ManifestType);
        }
      }
    }
  }

  return applications;
}

async function expandWorkspacePatterns(projectRoot: string, pattern: string): Promise<string[]> {
  if (!pattern.includes("*")) {
    return [pattern];
  }

  const baseDir = path.dirname(pattern);
  const globPattern = path.basename(pattern);

  try {
    const entries = await readdir(path.join(projectRoot, baseDir), { withFileTypes: true });
    const results: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const matched = matchGlob(globPattern, entry.name);
        if (matched) {
          results.push(path.posix.join(baseDir, entry.name));
        }
      }
    }
    return results;
  } catch {
    return [];
  }
}

function matchGlob(pattern: string, name: string): boolean {
  const regexPattern = pattern.replace(/\./g, "\\.").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${regexPattern}$`).test(name);
}

function isFormalMonorepo(
  workspaceConfig: WorkspaceConfig | null,
  monorepoConfigs: string[],
): boolean {
  if (workspaceConfig) return true;
  return monorepoConfigs.length > 0;
}

export async function discoverApplications(
  projectRoot: string,
  inventory: FileInventory,
  parsedFiles: ParsedFileCache,
): Promise<{
  applications: ApplicationIntelligence[];
  isMonorepo: boolean;
  workspaceConfig: WorkspaceConfig | null;
  monorepoConfigs: string[];
}> {
  const workspaceConfig = await detectWorkspaceConfig(projectRoot, inventory);
  const monorepoConfigs = MONOREPO_CONFIG_FILES.filter((f) =>
    inventory.entries.some((e) => !e.isDirectory && e.relativePath === f),
  );
  const isMonorepo = isFormalMonorepo(workspaceConfig, monorepoConfigs);

  const discoveredApps = await findApplicationRoots(projectRoot, inventory, workspaceConfig);

  const applications: ApplicationIntelligence[] = [];

  for (const app of discoveredApps) {
    const appInventory = createAppInventory(inventory, app.relativePath);
    const appParsedFiles = createAppParsedFiles(parsedFiles, app.relativePath);

    const languages = aggregateLanguages(appInventory, appParsedFiles);
    const frameworks = aggregateFrameworks(appInventory, appParsedFiles);
    const runtimes = aggregateRuntimes(appInventory, appParsedFiles);
    const packageManagers = aggregatePackageManagers(appInventory, appParsedFiles);
    const manifestPath = app.manifestPaths[0] ?? "unknown";
    const dependencies = aggregateDependencies(appInventory, parsedFiles, {
      owningApplication: app.id,
      manifestPath: path.posix.join(app.relativePath, "package.json"),
    });
    const environment = aggregateEnvironment(appInventory, appParsedFiles);
    const containers = aggregateContainers(appInventory, appParsedFiles);
    const deployments = aggregateDeployments(appInventory, appParsedFiles);

    const pmInfo = packageManagers[0] ? toPackageManagerInfo(packageManagers[0]) : undefined;
    const pkgJson = app.manifestTypes.includes("package.json")
      ? ((parsedFiles.json.get(manifestPath) as Record<string, unknown>) ?? {})
      : {};
    const scripts = (pkgJson["scripts"] as Record<string, string>) ?? {};
    const type = inferApplicationType(pkgJson, frameworks, scripts, appInventory);
    const buildCommand = inferBuildCommand(appParsedFiles, frameworks);
    const startCommand = inferStartCommand(appParsedFiles);
    const devCommand = inferDevCommand(appParsedFiles);
    const buildOutputDir = inferBuildOutputDir(frameworks, {});
    const declaredPorts = inferDeclaredPorts(appParsedFiles);
    const envVars = environment.referencedVariables ? [...environment.referencedVariables] : [];

    const evidence: Evidence[] = [
      createEvidence(
        "manifest-field",
        manifestPath,
        `Application manifest: ${manifestPath}`,
        "application-discovery",
        { relativePath: manifestPath },
      ),
    ];

    if (workspaceConfig) {
      evidence.push(
        createEvidence(
          "workspaces-field",
          "workspace config",
          `Part of ${workspaceConfig.packageManager} workspace`,
          "application-discovery",
        ),
      );
    }

    const confidence = calculateApplicationConfidence(
      app,
      languages,
      frameworks,
      runtimes,
      dependencies,
    );

    const application = createApplicationIntelligence(
      app.id,
      app.name,
      type,
      app.relativePath,
      languages,
      frameworks,
      pmInfo,
      buildCommand,
      startCommand,
      devCommand,
      buildOutputDir,
      declaredPorts,
      envVars,
      dependencies,
      evidence,
      confidence,
      runtimes[0],
    );

    if (containers[0]) application.containerConfig = containers[0];
    if (deployments[0]) application.deploymentConfig = deployments[0];

    applications.push(application);
  }

  return {
    applications,
    isMonorepo,
    workspaceConfig,
    monorepoConfigs,
  };
}

function createAppInventory(inventory: FileInventory, appRelativePath: string): FileInventory {
  const prefix = appRelativePath === "." ? "" : `${appRelativePath}/`;
  const entries = inventory.entries
    .filter((e) => e.relativePath === appRelativePath || e.relativePath.startsWith(prefix))
    .map((e) => ({
      ...e,
      relativePath: e.relativePath === appRelativePath ? "." : e.relativePath.slice(prefix.length),
    }));

  const filesByExtension = new Map<string, FileMetadata[]>();
  const filesByDirectory = new Map<string, FileMetadata[]>();

  for (const entry of entries) {
    if (!entry.isDirectory) {
      const extList = filesByExtension.get(entry.extension) ?? [];
      extList.push(entry as FileMetadata);
      filesByExtension.set(entry.extension, extList);

      const dirKey = path.dirname(entry.relativePath) || ".";
      const dirList = filesByDirectory.get(dirKey) ?? [];
      dirList.push(entry as FileMetadata);
      filesByDirectory.set(dirKey, dirList);
    }
  }

  return {
    projectRoot: path.join(inventory.projectRoot, appRelativePath),
    entries: Object.freeze(entries),
    filesByExtension: Object.freeze(new Map(filesByExtension)),
    filesByDirectory: Object.freeze(new Map(filesByDirectory)),
    stats: Object.freeze({
      totalFiles: entries.filter((e) => !e.isDirectory).length,
      totalDirectories: entries.filter((e) => e.isDirectory).length,
      totalBytes: entries.filter((e) => !e.isDirectory).reduce((sum, e) => sum + e.size, 0),
      scannedDirectories: entries.filter((e) => e.isDirectory).length,
      skippedEntries: 0,
      errors: 0,
    }),
  };
}

function createAppParsedFiles(
  parsedFiles: ParsedFileCache,
  appRelativePath: string,
): ParsedFileCache {
  const prefix = appRelativePath === "." ? "" : `${appRelativePath}/`;

  const filterMap = <T>(map: ReadonlyMap<string, T>, prefix: string): Map<string, T> => {
    const result = new Map<string, T>();
    for (const [key, value] of map) {
      if (key === appRelativePath || key.startsWith(prefix)) {
        const newKey =
          key === appRelativePath ? key.replace(appRelativePath, ".") : key.slice(prefix.length);
        result.set(newKey, value);
      }
    }
    return result;
  };

  return {
    json: Object.freeze(filterMap(parsedFiles.json, prefix)),
    yaml: Object.freeze(filterMap(parsedFiles.yaml, prefix)),
    toml: Object.freeze(filterMap(parsedFiles.toml, prefix)),
    env: Object.freeze(filterMap(parsedFiles.env, prefix)),
    dockerfile: Object.freeze(filterMap(parsedFiles.dockerfile, prefix)),
    compose: Object.freeze(filterMap(parsedFiles.compose, prefix)),
  };
}

function inferBuildCommand(
  parsedFiles: ParsedFileCache,
  frameworks: FrameworkDetection[],
): string | undefined {
  const pkg = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;
  const scripts = (pkg?.["scripts"] as Record<string, string>) ?? {};
  if (scripts["build"]) return scripts["build"];

  const fwNames = frameworks.map((f) => f.framework);
  if (fwNames.includes("nextjs")) return "next build";
  if (fwNames.includes("vite") || fwNames.includes("react") || fwNames.includes("vue"))
    return "vite build";

  return undefined;
}

function inferStartCommand(parsedFiles: ParsedFileCache): string | undefined {
  const pkg = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;
  const scripts = (pkg?.["scripts"] as Record<string, string>) ?? {};
  return scripts["start"];
}

function inferDevCommand(parsedFiles: ParsedFileCache): string | undefined {
  const pkg = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;
  const scripts = (pkg?.["scripts"] as Record<string, string>) ?? {};
  return scripts["dev"];
}

function inferDeclaredPorts(parsedFiles: ParsedFileCache): number[] {
  const ports: number[] = [];
  const pkg = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;
  const scripts = (pkg?.["scripts"] as Record<string, string>) ?? {};
  const portMatches = Object.values(scripts)
    .join(" ")
    .match(/--port\s+(\d+)|-p\s+(\d+)/g);
  if (portMatches) {
    for (const match of portMatches) {
      const num = parseInt(match.replace(/--port\s+|-p\s+/, ""), 10);
      if (!isNaN(num)) ports.push(num);
    }
  }
  return ports;
}

function calculateApplicationConfidence(
  app: DiscoveredApplication,
  languages: LanguageDetection[],
  frameworks: FrameworkDetection[],
  runtimes: RuntimeDetection[],
  dependencies: DependencyIntelligence[],
): Confidence {
  const evidences: Evidence[] = [];

  if (languages.length > 0) {
    evidences.push(
      createEvidence(
        "file-extension",
        app.relativePath,
        `Languages: ${languages.map((l) => l.language).join(", ")}`,
        "application-discovery",
      ),
    );
  }
  if (frameworks.length > 0) {
    evidences.push(
      createEvidence(
        "config-file",
        app.relativePath,
        `Frameworks: ${frameworks.map((f) => f.framework).join(", ")}`,
        "application-discovery",
      ),
    );
  }
  if (runtimes.length > 0) {
    evidences.push(
      createEvidence(
        "engine-field",
        app.relativePath,
        `Runtime: ${runtimes.map((r) => r.runtime).join(", ")}`,
        "application-discovery",
      ),
    );
  }
  if (dependencies.length > 0) {
    evidences.push(
      createEvidence(
        "dependency",
        app.relativePath,
        `${dependencies.length} dependencies`,
        "application-discovery",
      ),
    );
  }

  return calculateConfidence(evidences);
}
