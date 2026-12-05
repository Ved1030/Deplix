import type {
  FileInventory,
  ParsedFileCache,
  ScanMetadata,
  ProjectIntelligence,
  ProjectIdentity,
  LanguageDetection,
  FrameworkDetection,
  RuntimeDetection,
  PackageManagerDetection,
  PackageManagerInfo,
  ApplicationIntelligence,
  ServiceIntelligence,
  DependencyIntelligence,
  DatabaseIntelligence,
  EnvironmentIntelligence,
  InfrastructureIntelligence,
  ContainerIntelligence,
  DeploymentIntelligence,
  CicdIntelligence,
  ServiceRelationship,
  DiscoveryEvidence,
  ScannerWarning,
  Evidence,
  Confidence,
  LanguageName,
  LanguageRole,
  FrameworkName,
  FrameworkCategory,
  ApplicationType,
  ServiceRole,
  PackageManagerName,
  EnvFileVariable,
  EnvFileInfo,
  EnvFileCategory,
  DetectorCategory,
  DetectorResult,
  DockerfileStage,
  DockerfileIntelligence,
  RuntimeSource,
  EnvironmentVariableReference,
  FileLocation,
  ComposeServiceIntelligence,
  ComposePortMapping,
  ComposeNetworkIntelligence,
  ComposeVolumeIntelligence,
  ComposeHealthCheckIntelligence,
  ComposeBuildIntelligence,
  ComposeIntelligence,
} from "../types/index.js";
import { CONFIDENCE_HIGH, CONFIDENCE_MEDIUM, CONFIDENCE_LOW } from "../types/index.js";
import { createEvidence } from "./evidence.js";
import { inferRelationships } from "./relationships.js";
import path from "node:path";
import { safeReadTextSync } from "../../utils/fs.js";

export function createProjectIdentity(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): ProjectIdentity {
  const packageJson = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;
  const hasPackageJson = fileInventory.entries.some(
    (e) => !e.isDirectory && e.relativePath === "package.json",
  );

  let name: string | undefined;
  let version: string | undefined;

  if (packageJson && typeof packageJson["name"] === "string" && packageJson["name"].length > 0) {
    name = packageJson["name"];
  } else {
    name = path.basename(fileInventory.projectRoot);
  }
  if (
    packageJson &&
    typeof packageJson["version"] === "string" &&
    packageJson["version"].length > 0
  ) {
    version = packageJson["version"];
  }

  const identity: ProjectIdentity = {
    projectRoot: fileInventory.projectRoot,
    hasPackageJson,
  };

  if (name !== undefined) identity.name = name;
  if (version !== undefined) identity.version = version;

  return identity;
}

export function toPackageManagerInfo(detection: PackageManagerDetection): PackageManagerInfo {
  const info: PackageManagerInfo = {
    name: detection.name,
    confidence: detection.confidence,
    evidence: detection.evidence,
  };
  if (detection.version !== undefined) info.version = detection.version;
  if (detection.lockfilePath !== undefined) info.lockfilePath = detection.lockfilePath;
  if (detection.workspaceRoot !== undefined) info.workspaceRoot = detection.workspaceRoot;
  return info;
}

export function aggregateLanguages(
  fileInventory: FileInventory,
  _parsedFiles: ParsedFileCache,
): LanguageDetection[] {
  const languageMap = new Map<
    LanguageName,
    { count: number; extensions: Set<string>; evidence: Evidence[] }
  >();

  const extensionToLanguage: Record<string, LanguageName> = {
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".py": "python",
    ".java": "java",
    ".go": "go",
    ".rs": "rust",
    ".php": "php",
    ".cs": "csharp",
    ".rb": "ruby",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".dart": "dart",
    ".swift": "swift",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".c": "c",
    ".h": "c",
    ".scala": "scala",
    ".clj": "clojure",
    ".ex": "elixir",
    ".exs": "elixir",
    ".hs": "haskell",
    ".lua": "lua",
    ".pl": "perl",
    ".pm": "perl",
    ".r": "r",
    ".sh": "shell",
    ".bash": "shell",
    ".zsh": "shell",
    ".sql": "sql",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "css",
    ".sass": "css",
    ".less": "css",
    ".json": "json",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".dockerfile": "dockerfile",
    ".makefile": "makefile",
    ".cmake": "cmake",
    ".gradle": "gradle",
    ".pom": "maven",
  };

  for (const [ext, files] of fileInventory.filesByExtension) {
    const language = extensionToLanguage[ext.toLowerCase()];
    if (!language) continue;

    const entry = languageMap.get(language) ?? { count: 0, extensions: new Set(), evidence: [] };
    entry.count += files.length;
    entry.extensions.add(ext);
    for (const file of files.slice(0, 5)) {
      entry.evidence.push(
        createEvidence(
          "file-extension",
          file.relativePath,
          `Found ${language} file: ${file.relativePath}`,
          "language-detector",
          { relativePath: file.relativePath },
        ),
      );
    }
    languageMap.set(language, entry);
  }

  const totalFiles = Array.from(languageMap.values()).reduce((sum, e) => sum + e.count, 0);

  return Array.from(languageMap.entries())
    .map(([language, data]) => ({
      language,
      role: determineLanguageRole(language, data.count, totalFiles),
      confidence:
        data.count > totalFiles * 0.3
          ? CONFIDENCE_HIGH
          : data.count > totalFiles * 0.1
            ? CONFIDENCE_MEDIUM
            : CONFIDENCE_LOW,
      evidence: data.evidence,
      fileCount: data.count,
      primaryExtensions: Array.from(data.extensions),
    }))
    .sort((a, b) => b.fileCount - a.fileCount);
}

export function determineLanguageRole(
  language: LanguageName,
  count: number,
  totalFiles: number,
): LanguageRole {
  if (count / totalFiles > 0.5) return "primary";
  if (
    ["json", "yaml", "toml", "dockerfile", "makefile", "cmake", "gradle", "maven"].includes(
      language,
    )
  )
    return "configuration";
  return "secondary";
}

export function aggregateFrameworks(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): FrameworkDetection[] {
  const frameworks: FrameworkDetection[] = [];
  const packageJson = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;

  if (!packageJson) return frameworks;

  const allDeps: Record<string, string> = {
    ...((packageJson["dependencies"] as Record<string, string>) ?? {}),
    ...((packageJson["devDependencies"] as Record<string, string>) ?? {}),
    ...((packageJson["peerDependencies"] as Record<string, string>) ?? {}),
    ...((packageJson["optionalDependencies"] as Record<string, string>) ?? {}),
  };

  const frameworkSignatures: Array<{
    name: FrameworkName;
    category: FrameworkCategory;
    deps: string[];
    configs: string[];
    entryPatterns: string[];
  }> = [
    {
      name: "nextjs",
      category: "fullstack",
      deps: ["next"],
      configs: ["next.config.js", "next.config.ts"],
      entryPatterns: ["pages/", "app/"],
    },
    {
      name: "react",
      category: "frontend",
      deps: ["react", "react-dom"],
      configs: [],
      entryPatterns: ["src/App.", "src/index."],
    },
    {
      name: "vite",
      category: "build-tool",
      deps: ["vite"],
      configs: ["vite.config.ts", "vite.config.js"],
      entryPatterns: [],
    },
    {
      name: "vue",
      category: "frontend",
      deps: ["vue"],
      configs: ["vue.config.js", "vue.config.ts"],
      entryPatterns: [],
    },
    {
      name: "nuxt",
      category: "fullstack",
      deps: ["nuxt"],
      configs: ["nuxt.config.ts", "nuxt.config.js"],
      entryPatterns: [],
    },
    {
      name: "angular",
      category: "frontend",
      deps: ["@angular/core"],
      configs: ["angular.json"],
      entryPatterns: ["src/main.ts"],
    },
    {
      name: "svelte",
      category: "frontend",
      deps: ["svelte"],
      configs: ["svelte.config.js"],
      entryPatterns: [],
    },
    {
      name: "sveltekit",
      category: "fullstack",
      deps: ["@sveltejs/kit"],
      configs: ["svelte.config.js"],
      entryPatterns: ["src/routes/"],
    },
    {
      name: "astro",
      category: "frontend",
      deps: ["astro"],
      configs: ["astro.config.mjs"],
      entryPatterns: ["src/pages/"],
    },
    {
      name: "express",
      category: "backend",
      deps: ["express"],
      configs: [],
      entryPatterns: ["src/index.ts", "src/app.ts", "server.ts", "app.js", "index.js"],
    },
    { name: "fastify", category: "backend", deps: ["fastify"], configs: [], entryPatterns: [] },
    {
      name: "nestjs",
      category: "backend",
      deps: ["@nestjs/core"],
      configs: ["nest-cli.json"],
      entryPatterns: ["src/main.ts"],
    },
    { name: "koa", category: "backend", deps: ["koa"], configs: [], entryPatterns: [] },
    { name: "hono", category: "backend", deps: ["hono"], configs: [], entryPatterns: [] },
    {
      name: "fastapi",
      category: "backend",
      deps: ["fastapi"],
      configs: [],
      entryPatterns: ["main.py", "app.py"],
    },
    {
      name: "flask",
      category: "backend",
      deps: ["flask"],
      configs: [],
      entryPatterns: ["app.py", "main.py"],
    },
    {
      name: "django",
      category: "fullstack",
      deps: ["django"],
      configs: ["manage.py", "settings.py"],
      entryPatterns: [],
    },
    {
      name: "commander",
      category: "cli",
      deps: ["commander"],
      configs: [],
      entryPatterns: [],
    },
    {
      name: "@clack/prompts",
      category: "cli",
      deps: ["@clack/prompts"],
      configs: [],
      entryPatterns: [],
    },
    {
      name: "yargs",
      category: "cli",
      deps: ["yargs"],
      configs: [],
      entryPatterns: [],
    },
    {
      name: "oclif",
      category: "cli",
      deps: ["oclif"],
      configs: [],
      entryPatterns: [],
    },
    {
      name: "caporal",
      category: "cli",
      deps: ["caporal"],
      configs: [],
      entryPatterns: [],
    },
    {
      name: "vorpal",
      category: "cli",
      deps: ["vorpal"],
      configs: [],
      entryPatterns: [],
    },
  ];

  for (const sig of frameworkSignatures) {
    const hasDep = sig.deps.some((d) => allDeps[d]);
    const hasConfig = sig.configs.some((c) =>
      fileInventory.entries.some((e) => !e.isDirectory && e.relativePath === c),
    );
    const matchedEntryPoints = sig.entryPatterns
      .flatMap((p) =>
        fileInventory.entries
          .filter((e) => !e.isDirectory && e.relativePath.includes(p))
          .map((e) => e.relativePath),
      )
      .filter((v, i, a) => a.indexOf(v) === i);

    if (hasDep || hasConfig) {
      const evidence: Evidence[] = [];
      if (hasDep) {
        for (const dep of sig.deps) {
          if (allDeps[dep]) {
            evidence.push(
              createEvidence(
                "dependency",
                "package.json",
                `Dependency found: ${dep}@${allDeps[dep]}`,
                "framework-detector",
                { relativePath: "package.json" },
              ),
            );
          }
        }
      }
      if (hasConfig) {
        for (const config of sig.configs) {
          if (fileInventory.entries.some((e) => !e.isDirectory && e.relativePath === config)) {
            evidence.push(
              createEvidence(
                "config-file",
                config,
                `Configuration file found: ${config}`,
                "framework-detector",
                { relativePath: config },
              ),
            );
          }
        }
      }
      if (matchedEntryPoints.length > 0) {
        for (const entryPoint of matchedEntryPoints) {
          evidence.push(
            createEvidence(
              "source-import",
              entryPoint,
              `Entry point for ${sig.name}: ${entryPoint}`,
              "framework-detector",
              { relativePath: entryPoint },
            ),
          );
        }
      }

      const fw: FrameworkDetection = {
        framework: sig.name,
        category: sig.category,
        confidence:
          hasDep && hasConfig ? CONFIDENCE_HIGH : hasDep ? CONFIDENCE_MEDIUM : CONFIDENCE_LOW,
        evidence,
        configurationFiles: sig.configs.filter((c) =>
          fileInventory.entries.some((e) => !e.isDirectory && e.relativePath === c),
        ),
        entryPoints: matchedEntryPoints,
      };
      if (hasDep) {
        const depName = sig.deps.find((d) => allDeps[d]);
        const depVersion = depName ? allDeps[depName] : undefined;
        if (depVersion !== undefined) fw.version = depVersion;
      }
      frameworks.push(fw);
    }
  }

  return frameworks;
}

export function aggregateRuntimes(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): RuntimeDetection[] {
  const runtimes: RuntimeDetection[] = [];
  const packageJson = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;

  const nodeResult = checkNodeRuntime(fileInventory, packageJson);
  if (nodeResult) runtimes.push(nodeResult);

  const bunResult = checkBunRuntime(fileInventory, packageJson);
  if (bunResult) runtimes.push(bunResult);

  const pythonResult = checkPythonRuntime(fileInventory, parsedFiles);
  if (pythonResult) runtimes.push(pythonResult);

  const goResult = checkGoRuntime(fileInventory);
  if (goResult) runtimes.push(goResult);

  const rustResult = checkRustRuntime(fileInventory);
  if (rustResult) runtimes.push(rustResult);

  const javaResult = checkJavaRuntime(fileInventory);
  if (javaResult) runtimes.push(javaResult);

  return runtimes;
}

function checkNodeRuntime(
  fileInventory: FileInventory,
  packageJson: Record<string, unknown> | undefined,
): RuntimeDetection | null {
  const evidence: Evidence[] = [];
  let version: string | undefined;
  const declaredIn: RuntimeSource[] = [];

  const enginesObj = packageJson?.["engines"];
  if (enginesObj && typeof enginesObj === "object") {
    const engines = enginesObj as Record<string, string>;
    if (engines["node"]) {
      version = engines["node"];
      evidence.push(
        createEvidence(
          "engine-field",
          "package.json",
          `Node.js engine: ${engines["node"]}`,
          "runtime-detector",
          { relativePath: "package.json" },
        ),
      );
      declaredIn.push("package-json-engines");
    }
  }

  const nvmrc = fileInventory.entries.find((e) => !e.isDirectory && e.relativePath === ".nvmrc");
  if (nvmrc && !version) {
    evidence.push(
      createEvidence(
        "manifest-field",
        ".nvmrc",
        "Node.js version specified in .nvmrc",
        "runtime-detector",
        { relativePath: ".nvmrc" },
      ),
    );
    declaredIn.push("nvmrc");
  }

  const nodeVersion = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === ".node-version",
  );
  if (nodeVersion && !version) {
    evidence.push(
      createEvidence(
        "manifest-field",
        ".node-version",
        "Node.js version specified in .node-version",
        "runtime-detector",
        { relativePath: ".node-version" },
      ),
    );
    declaredIn.push("node-version");
  }

  if (evidence.length > 0) {
    const result: RuntimeDetection = {
      runtime: "node",
      confidence: version ? CONFIDENCE_HIGH : CONFIDENCE_MEDIUM,
      evidence,
      configurationFiles: evidence.map((e) => e.source).filter((v, i, a) => a.indexOf(v) === i),
      declaredIn,
    };
    if (version !== undefined) result.version = version;
    return result;
  }
  return null;
}

function checkBunRuntime(
  fileInventory: FileInventory,
  packageJson: Record<string, unknown> | undefined,
): RuntimeDetection | null {
  const evidence: Evidence[] = [];

  const enginesObj = packageJson?.["engines"];
  if (enginesObj && typeof enginesObj === "object") {
    const engines = enginesObj as Record<string, string>;
    const bunVersion = engines["bun"];
    if (bunVersion) {
      evidence.push(
        createEvidence(
          "engine-field",
          "package.json",
          `Bun engine: ${bunVersion}`,
          "runtime-detector",
          { relativePath: "package.json" },
        ),
      );
      return {
        runtime: "bun",
        version: bunVersion,
        confidence: CONFIDENCE_HIGH,
        evidence,
        configurationFiles: ["package.json"],
        declaredIn: ["package-json-engines"],
      };
    }
  }

  const bunLock = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "bun.lockb",
  );
  if (bunLock) {
    evidence.push(
      createEvidence("lockfile-entry", "bun.lockb", "Bun lockfile detected", "runtime-detector", {
        relativePath: "bun.lockb",
      }),
    );
    return {
      runtime: "bun",
      confidence: CONFIDENCE_MEDIUM,
      evidence,
      configurationFiles: ["bun.lockb"],
      declaredIn: ["package-json-engines"],
    };
  }
  return null;
}

function checkPythonRuntime(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): RuntimeDetection | null {
  const evidence: Evidence[] = [];
  let version: string | undefined;

  const pyVersion = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === ".python-version",
  );
  if (pyVersion) {
    version = "from .python-version";
    evidence.push(
      createEvidence(
        "manifest-field",
        ".python-version",
        "Python version specified in .python-version",
        "runtime-detector",
        { relativePath: ".python-version" },
      ),
    );
  }

  const pyproject = parsedFiles.toml.get("pyproject.toml") as Record<string, unknown> | undefined;
  const projectObj = pyproject?.["project"];
  if (projectObj && typeof projectObj === "object") {
    const project = projectObj as Record<string, unknown>;
    if (project["requires_python"]) {
      version = String(project["requires_python"]);
      evidence.push(
        createEvidence(
          "manifest-field",
          "pyproject.toml",
          `Python requires: ${project["requires_python"]}`,
          "runtime-detector",
          { relativePath: "pyproject.toml" },
        ),
      );
    }
  }

  if (evidence.length > 0) {
    const result: RuntimeDetection = {
      runtime: "python",
      confidence: CONFIDENCE_MEDIUM,
      evidence,
      configurationFiles: evidence.map((e) => e.source).filter((v, i, a) => a.indexOf(v) === i),
      declaredIn: ["python-version", "pyproject-toml"],
    };
    if (version !== undefined) result.version = version;
    return result;
  }
  return null;
}

function checkGoRuntime(fileInventory: FileInventory): RuntimeDetection | null {
  const goMod = fileInventory.entries.find((e) => !e.isDirectory && e.relativePath === "go.mod");
  if (goMod) {
    return {
      runtime: "go",
      confidence: CONFIDENCE_HIGH,
      evidence: [
        createEvidence("manifest-field", "go.mod", "Go module detected", "runtime-detector", {
          relativePath: "go.mod",
        }),
      ],
      configurationFiles: ["go.mod"],
      declaredIn: ["go-mod"],
    };
  }
  return null;
}

function checkRustRuntime(fileInventory: FileInventory): RuntimeDetection | null {
  const cargoToml = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "Cargo.toml",
  );
  if (cargoToml) {
    return {
      runtime: "rust",
      confidence: CONFIDENCE_HIGH,
      evidence: [
        createEvidence(
          "manifest-field",
          "Cargo.toml",
          "Rust Cargo project detected",
          "runtime-detector",
          { relativePath: "Cargo.toml" },
        ),
      ],
      configurationFiles: ["Cargo.toml"],
      declaredIn: ["cargo-toml"],
    };
  }
  return null;
}

function checkJavaRuntime(fileInventory: FileInventory): RuntimeDetection | null {
  const hasPom = fileInventory.entries.some((e) => !e.isDirectory && e.relativePath === "pom.xml");
  const hasGradle = fileInventory.entries.some(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "build.gradle" || e.relativePath === "build.gradle.kts"),
  );
  if (hasPom || hasGradle) {
    const evidence: Evidence[] = [];
    if (hasPom)
      evidence.push(
        createEvidence("manifest-field", "pom.xml", "Maven project detected", "runtime-detector", {
          relativePath: "pom.xml",
        }),
      );
    if (hasGradle)
      evidence.push(
        createEvidence(
          "manifest-field",
          "build.gradle",
          "Gradle project detected",
          "runtime-detector",
          { relativePath: "build.gradle" },
        ),
      );
    return {
      runtime: "java",
      confidence: CONFIDENCE_HIGH,
      evidence,
      configurationFiles: evidence.map((e) => e.source),
      declaredIn: ["pom-xml", "build-gradle"],
    };
  }
  return null;
}

export function aggregatePackageManagers(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): PackageManagerDetection[] {
  const detections: PackageManagerDetection[] = [];
  const packageJson = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;

  const pmChecks: Array<{
    name: PackageManagerName;
    check: () => {
      version?: string;
      lockfilePath?: string;
      evidence: Evidence[];
      confidence: Confidence;
    } | null;
  }> = [
    {
      name: "pnpm",
      check: () => {
        const lockfile = fileInventory.entries.find(
          (e) => !e.isDirectory && e.relativePath === "pnpm-lock.yaml",
        );
        const workspaceFile = fileInventory.entries.find(
          (e) => !e.isDirectory && e.relativePath === "pnpm-workspace.yaml",
        );
        if (lockfile || workspaceFile) {
          const evidence: Evidence[] = [];
          if (lockfile) {
            evidence.push(
              createEvidence(
                "lockfile-entry",
                "pnpm-lock.yaml",
                "pnpm lockfile detected",
                "package-manager-detector",
                { relativePath: "pnpm-lock.yaml" },
              ),
            );
          }
          if (workspaceFile) {
            evidence.push(
              createEvidence(
                "config-file",
                "pnpm-workspace.yaml",
                "pnpm workspace configuration detected",
                "package-manager-detector",
                { relativePath: "pnpm-workspace.yaml" },
              ),
            );
          }
          const pmField = packageJson?.["packageManager"];
          if (pmField && typeof pmField === "string" && pmField.startsWith("pnpm@")) {
            evidence.push(
              createEvidence(
                "package-manager-field",
                "package.json",
                `packageManager field: ${pmField}`,
                "package-manager-detector",
                { relativePath: "package.json" },
              ),
            );
            return {
              version: pmField.split("@")[1],
              lockfilePath: lockfile ? "pnpm-lock.yaml" : undefined,
              evidence,
              confidence: CONFIDENCE_HIGH,
            } as {
              version?: string;
              lockfilePath?: string;
              evidence: Evidence[];
              confidence: Confidence;
            };
          }
          return {
            lockfilePath: lockfile ? "pnpm-lock.yaml" : undefined,
            evidence,
            confidence: CONFIDENCE_HIGH,
          } as {
            version?: string;
            lockfilePath?: string;
            evidence: Evidence[];
            confidence: Confidence;
          };
        }
        return null;
      },
    },
    {
      name: "yarn",
      check: () => {
        const lockfile = fileInventory.entries.find(
          (e) => !e.isDirectory && e.relativePath === "yarn.lock",
        );
        if (lockfile) {
          const evidence: Evidence[] = [
            createEvidence(
              "lockfile-entry",
              "yarn.lock",
              "Yarn lockfile detected",
              "package-manager-detector",
              { relativePath: "yarn.lock" },
            ),
          ];
          const pmField = packageJson?.["packageManager"];
          if (pmField && typeof pmField === "string" && pmField.startsWith("yarn@")) {
            evidence.push(
              createEvidence(
                "package-manager-field",
                "package.json",
                `packageManager field: ${pmField}`,
                "package-manager-detector",
                { relativePath: "package.json" },
              ),
            );
            return {
              version: pmField.split("@")[1],
              lockfilePath: "yarn.lock",
              evidence,
              confidence: CONFIDENCE_HIGH,
            } as {
              version?: string;
              lockfilePath?: string;
              evidence: Evidence[];
              confidence: Confidence;
            };
          }
          return { lockfilePath: "yarn.lock", evidence, confidence: CONFIDENCE_HIGH } as {
            version?: string;
            lockfilePath?: string;
            evidence: Evidence[];
            confidence: Confidence;
          };
        }
        return null;
      },
    },
    {
      name: "bun",
      check: () => {
        const lockfile = fileInventory.entries.find(
          (e) => !e.isDirectory && e.relativePath === "bun.lockb",
        );
        if (lockfile) {
          return {
            lockfilePath: "bun.lockb",
            evidence: [
              createEvidence(
                "lockfile-entry",
                "bun.lockb",
                "Bun lockfile detected",
                "package-manager-detector",
                { relativePath: "bun.lockb" },
              ),
            ],
            confidence: CONFIDENCE_HIGH,
          } as {
            version?: string;
            lockfilePath?: string;
            evidence: Evidence[];
            confidence: Confidence;
          };
        }
        return null;
      },
    },
    {
      name: "npm",
      check: () => {
        const lockfile = fileInventory.entries.find(
          (e) => !e.isDirectory && e.relativePath === "package-lock.json",
        );
        if (lockfile) {
          return {
            lockfilePath: "package-lock.json",
            evidence: [
              createEvidence(
                "lockfile-entry",
                "package-lock.json",
                "npm lockfile detected",
                "package-manager-detector",
                { relativePath: "package-lock.json" },
              ),
            ],
            confidence: CONFIDENCE_MEDIUM,
          } as {
            version?: string;
            lockfilePath?: string;
            evidence: Evidence[];
            confidence: Confidence;
          };
        }
        if (packageJson) {
          return {
            evidence: [
              createEvidence(
                "manifest-field",
                "package.json",
                "package.json present (defaulting to npm)",
                "package-manager-detector",
                { relativePath: "package.json" },
              ),
            ],
            confidence: CONFIDENCE_LOW,
          } as {
            version?: string;
            lockfilePath?: string;
            evidence: Evidence[];
            confidence: Confidence;
          };
        }
        return null;
      },
    },
  ];

  for (const pm of pmChecks) {
    const result = pm.check();
    if (result) {
      const detection: PackageManagerDetection = {
        name: pm.name,
        confidence: result.confidence,
        evidence: result.evidence,
      };
      if (result.version !== undefined) detection.version = result.version;
      if (result.lockfilePath !== undefined) detection.lockfilePath = result.lockfilePath;
      detections.push(detection);
    }
  }

  if (detections.length === 0) {
    detections.push({
      name: "unknown",
      confidence: CONFIDENCE_LOW,
      evidence: [
        createEvidence(
          "manifest-field",
          "none",
          "No package manager detected",
          "package-manager-detector",
        ),
      ],
    });
  }

  return detections;
}

export function aggregateDependencies(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
  options?: { owningApplication?: string; manifestPath?: string },
): DependencyIntelligence[] {
  const deps: DependencyIntelligence[] = [];
  const manifestPath = options?.manifestPath ?? "package.json";
  const packageJson = parsedFiles.json.get(manifestPath) as Record<string, unknown> | undefined;

  if (!packageJson) return deps;

  const scripts = (packageJson["scripts"] as Record<string, string>) ?? {};
  const scriptContent = Object.values(scripts).join(" ");

  const categories: Array<{ key: string; category: DependencyIntelligence["category"] }> = [
    { key: "dependencies", category: "production" },
    { key: "devDependencies", category: "development" },
    { key: "peerDependencies", category: "peer" },
    { key: "optionalDependencies", category: "optional" },
  ];

  for (const { key, category } of categories) {
    const depObj = packageJson[key] as Record<string, string> | undefined;
    if (!depObj) continue;

    for (const [name, version] of Object.entries(depObj)) {
      const isUsed = checkDependencyUsage(name, scriptContent, fileInventory);
      const dep: DependencyIntelligence = {
        name,
        declaredVersion: version,
        category,
        manifestPath,
        technologyTags: inferTechnologyTags(name),
        evidence: [
          createEvidence(
            "dependency",
            manifestPath,
            `${name}@${version} (${category})`,
            "dependency-detector",
            { relativePath: manifestPath },
          ),
        ],
        isUsed,
        ...(options?.owningApplication !== undefined
          ? { owningApplication: options.owningApplication }
          : {}),
      };
      deps.push(dep);
    }
  }

  return deps;
}

export function aggregateProjectDependencies(
  applications: ApplicationIntelligence[],
): DependencyIntelligence[] {
  const allDeps: DependencyIntelligence[] = [];

  for (const app of applications) {
    for (const dep of app.dependencies) {
      allDeps.push(dep);
    }
  }

  return allDeps;
}

function checkDependencyUsage(
  name: string,
  scriptContent: string,
  fileInventory: FileInventory,
): boolean {
  const lowerName = name.toLowerCase();

  if (scriptContent.includes(name)) return true;
  if (scriptContent.includes(lowerName)) return true;

  const binField = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "package.json",
  );
  if (binField) {
    // Bin field presence indicates CLI usage
  }

  const cliBinNames = ["commander", "@clack/prompts", "yargs", "oclif", "caporal", "vorpal"];
  if (cliBinNames.includes(lowerName)) return true;

  const buildToolNames = [
    "typescript",
    "tsup",
    "tsx",
    "vite",
    "webpack",
    "rollup",
    "esbuild",
    "swc",
  ];
  if (buildToolNames.includes(lowerName)) return true;

  const testToolNames = ["vitest", "jest", "mocha", "cypress", "playwright", "@vitest/coverage-v8"];
  if (testToolNames.includes(lowerName)) return true;

  const lintToolNames = ["eslint", "prettier", "typescript-eslint", "@eslint/js"];
  if (lintToolNames.includes(lowerName)) return true;

  return false;
}

export function inferTechnologyTags(name: string): string[] {
  const tags: string[] = [];
  const lower = name.toLowerCase();

  if (lower.startsWith("@types/")) tags.push("types");
  if (lower.includes("react")) tags.push("react");
  if (lower.includes("vue")) tags.push("vue");
  if (lower.includes("angular")) tags.push("angular");
  if (lower.includes("svelte")) tags.push("svelte");
  if (lower.includes("next")) tags.push("nextjs");
  if (lower.includes("express")) tags.push("express");
  if (lower.includes("fastify")) tags.push("fastify");
  if (lower.includes("nest")) tags.push("nestjs");
  if (lower.includes("koa")) tags.push("koa");
  if (lower.includes("hono")) tags.push("hono");
  if (lower.includes("typescript")) tags.push("typescript");
  if (lower.includes("eslint")) tags.push("linting");
  if (lower.includes("prettier")) tags.push("formatting");
  if (lower.includes("jest") || lower.includes("vitest") || lower.includes("mocha"))
    tags.push("testing");
  if (
    lower.includes("prisma") ||
    lower.includes("drizzle") ||
    lower.includes("typeorm") ||
    lower.includes("sequelize")
  )
    tags.push("orm");
  if (lower.includes("redis") || lower.includes("ioredis")) tags.push("redis");
  if (lower.includes("postgres") || lower.includes("pg")) tags.push("postgresql");
  if (lower.includes("mongodb") || lower.includes("mongoose")) tags.push("mongodb");

  return tags;
}

export function createApplicationIntelligence(
  id: string,
  name: string,
  type: ApplicationType,
  relativePath: string,
  languages: LanguageDetection[],
  frameworks: FrameworkDetection[],
  packageManager: PackageManagerInfo | undefined,
  buildCommand: string | undefined,
  startCommand: string | undefined,
  devCommand: string | undefined,
  buildOutputDirectory: string | undefined,
  declaredPorts: number[],
  environmentVariables: EnvironmentVariableReference[],
  dependencies: DependencyIntelligence[],
  evidence: Evidence[],
  confidence: Confidence,
  runtime: RuntimeDetection | undefined,
): ApplicationIntelligence {
  const app: ApplicationIntelligence = {
    id,
    name,
    type,
    relativePath,
    languages,
    frameworks,
    declaredPorts,
    environmentVariables,
    dependencies,
    evidence,
    confidence,
  };
  if (packageManager !== undefined) app.packageManager = packageManager;
  if (buildCommand !== undefined) app.buildCommand = buildCommand;
  if (startCommand !== undefined) app.startCommand = startCommand;
  if (devCommand !== undefined) app.devCommand = devCommand;
  if (buildOutputDirectory !== undefined) app.buildOutputDirectory = buildOutputDirectory;
  if (runtime !== undefined) app.runtime = runtime;
  return app;
}

export function aggregateApplications(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
  languages: LanguageDetection[],
  frameworks: FrameworkDetection[],
  runtimes: RuntimeDetection[],
  packageManagers: PackageManagerDetection[],
  dependencies: DependencyIntelligence[],
): ApplicationIntelligence[] {
  const apps: ApplicationIntelligence[] = [];
  const packageJson = parsedFiles.json.get("package.json") as Record<string, unknown> | undefined;

  if (!packageJson) {
    const pmInfo = packageManagers[0] ? toPackageManagerInfo(packageManagers[0]) : undefined;
    const app = createApplicationIntelligence(
      "root",
      "root",
      "unknown",
      ".",
      languages,
      frameworks,
      pmInfo,
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      [],
      [],
      [],
      CONFIDENCE_LOW,
      runtimes[0],
    );
    return [app];
  }

  const scripts = (packageJson["scripts"] as Record<string, string>) ?? {};
  const buildCommand = scripts["build"];
  const startCommand = scripts["start"];
  const devCommand = scripts["dev"];
  const buildOutputDirectory = inferBuildOutputDir(frameworks, scripts);
  const pmInfo = packageManagers[0] ? toPackageManagerInfo(packageManagers[0]) : undefined;
  const type = inferApplicationType(packageJson, frameworks, scripts, fileInventory);

  const app = createApplicationIntelligence(
    "root",
    String(packageJson["name"] ?? "root"),
    type,
    ".",
    languages,
    frameworks,
    pmInfo,
    buildCommand,
    startCommand,
    devCommand,
    buildOutputDirectory,
    [],
    [],
    dependencies,
    [
      createEvidence(
        "manifest-field",
        "package.json",
        `Application: ${packageJson["name"]}`,
        "application-detector",
        { relativePath: "package.json" },
      ),
    ],
    CONFIDENCE_MEDIUM,
    runtimes[0],
  );

  apps.push(app);

  return apps;
}

export function inferApplicationType(
  packageJson: Record<string, unknown>,
  frameworks: FrameworkDetection[],
  scripts: Record<string, string>,
  fileInventory?: FileInventory,
): ApplicationType {
  const fwNames = frameworks.map((f) => f.framework);

  // Check for Next.js with API routes
  if (fwNames.includes("nextjs")) {
    const hasApiRoutes = fileInventory?.entries.some(
      (e) =>
        !e.isDirectory &&
        (e.relativePath.startsWith("pages/api/") ||
          e.relativePath.startsWith("app/api/") ||
          e.relativePath.includes("/api/route.")),
    );
    if (hasApiRoutes) return "fullstack";
    // Next.js without API routes is frontend with SSR capabilities
    return "frontend";
  }

  // Check for Nuxt with server routes
  if (fwNames.includes("nuxt")) {
    const hasServerRoutes = fileInventory?.entries.some(
      (e) => !e.isDirectory && e.relativePath.startsWith("server/"),
    );
    if (hasServerRoutes) return "fullstack";
    return "frontend";
  }

  // Check for SvelteKit with API routes
  if (fwNames.includes("sveltekit")) {
    const hasApiRoutes = fileInventory?.entries.some(
      (e) => !e.isDirectory && e.relativePath.startsWith("src/routes/api/"),
    );
    if (hasApiRoutes) return "fullstack";
    return "frontend";
  }

  // Check for Astro with API routes
  if (fwNames.includes("astro")) {
    const hasApiRoutes = fileInventory?.entries.some(
      (e) => !e.isDirectory && e.relativePath.startsWith("src/pages/api/"),
    );
    if (hasApiRoutes) return "fullstack";
    return "frontend";
  }

  // Django is fullstack by nature
  if (fwNames.includes("django")) return "fullstack";

  // Frontend frameworks
  if (
    fwNames.includes("react") ||
    fwNames.includes("vue") ||
    fwNames.includes("svelte") ||
    fwNames.includes("angular") ||
    fwNames.includes("astro")
  ) {
    return "frontend";
  }

  // Backend frameworks
  if (
    fwNames.includes("express") ||
    fwNames.includes("fastify") ||
    fwNames.includes("nestjs") ||
    fwNames.includes("koa") ||
    fwNames.includes("hono") ||
    fwNames.includes("fastapi") ||
    fwNames.includes("flask")
  ) {
    return "backend";
  }

  // Check for CLI indicators
  const binField = packageJson["bin"];
  const hasBinField =
    binField &&
    (typeof binField === "string" ||
      (typeof binField === "object" && Object.keys(binField).length > 0));
  const mainField = packageJson["main"];
  const hasCliMain =
    typeof mainField === "string" && (mainField.includes("cli") || mainField.includes("bin"));

  const cliFrameworkDeps = ["commander", "@clack/prompts", "yargs", "oclif", "caporal", "vorpal"];
  const allDeps = [
    ...Object.keys((packageJson["dependencies"] as Record<string, string>) ?? {}),
    ...Object.keys((packageJson["devDependencies"] as Record<string, string>) ?? {}),
  ];
  const hasCliFramework = cliFrameworkDeps.some((d) => allDeps.includes(d));

  if (hasBinField || hasCliFramework || hasCliMain) {
    return "cli";
  }

  // Check for worker indicators
  const workerDeps = [
    "bull",
    "bullmq",
    "celery",
    "dramatiq",
    "redis-smq",
    "pg-boss",
    "graphile-worker",
  ];
  const hasWorkerDep = workerDeps.some((d) => allDeps.includes(d));
  const hasWorkerScript = scripts["worker"] || scripts["queue"] || scripts["jobs"];

  if (hasWorkerDep || hasWorkerScript) {
    return "worker";
  }

  // Check for shared package / library
  const isPrivate = packageJson["private"] === true;
  const hasExports = packageJson["exports"] !== undefined;
  const hasMainOnly = typeof mainField === "string" && !hasBinField;
  const noStartScript = !scripts["start"];
  const hasBuildScript = !!scripts["build"];
  const hasTypes = packageJson["types"] !== undefined || packageJson["typings"] !== undefined;

  // Workspace coordinator: private, no main, has workspaces
  const hasWorkspaces = packageJson["workspaces"] !== undefined;
  if (isPrivate && hasWorkspaces && !hasMainOnly) {
    return "workspace-coordinator";
  }

  // Shared package / library: has exports/main/types, no start script, has build
  if ((hasExports || hasMainOnly || hasTypes) && noStartScript && hasBuildScript && !isPrivate) {
    return "library";
  }

  // Infrastructure-only: has Docker/compose but no application code
  const hasDockerfile = fileInventory?.entries.some(
    (e) => !e.isDirectory && e.relativePath.match(/^Dockerfile|\.dockerfile$/),
  );
  const hasCompose = fileInventory?.entries.some(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "compose.yaml" ||
        e.relativePath === "compose.yml" ||
        e.relativePath.startsWith("docker-compose.")),
  );
  const hasAppCode = fileInventory?.entries.some(
    (e) =>
      !e.isDirectory &&
      [".ts", ".js", ".py", ".go", ".rs", ".java", ".cs", ".php", ".rb"].includes(e.extension),
  );

  if ((hasDockerfile || hasCompose) && !hasAppCode) {
    return "infrastructure-only";
  }

  // SDK: has exports, types, but no build script (or just type definitions)
  if (hasExports && hasTypes && !hasBuildScript && noStartScript) {
    return "sdk";
  }

  if (scripts["build"] && !scripts["start"]) return "library";
  if (scripts["start"] && !scripts["build"]) return "cli";

  return "unknown";
}

export function inferBuildOutputDir(
  frameworks: FrameworkDetection[],
  scripts: Record<string, string>,
): string | undefined {
  const fwNames = frameworks.map((f) => f.framework);
  if (fwNames.includes("nextjs")) return ".next";
  if (fwNames.includes("nuxt")) return ".output";
  if (
    fwNames.includes("vite") ||
    fwNames.includes("react") ||
    fwNames.includes("vue") ||
    fwNames.includes("svelte") ||
    fwNames.includes("angular")
  )
    return "dist";
  if (scripts["build"]?.includes("dist")) return "dist";
  if (scripts["build"]?.includes("build")) return "build";
  return undefined;
}

export function aggregateEnvironment(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): EnvironmentIntelligence {
  const declaredVariables: EnvFileVariable[] = [];
  const environmentFiles: EnvFileInfo[] = [];
  const referencedVariablesMap = new Map<
    string,
    {
      name: string;
      files: Set<string>;
      lines: Map<string, number[]>;
      sourceType: "code-reference" | "public-client" | "declaration";
    }
  >();

  // Scan .env files for declared variables
  for (const [path, envResult] of parsedFiles.env) {
    const isExample = path.includes(".example") || path.includes(".template");
    let category: EnvFileCategory = "unknown";
    if (isExample) category = "example";
    else if (path.endsWith(".local")) category = "local";
    else if (path.endsWith(".production")) category = "production";
    else if (path.endsWith(".development")) category = "development";

    environmentFiles.push({
      path,
      category,
      variableCount: envResult.variables.length,
      isExample,
    });

    for (const decl of envResult.declarations) {
      declaredVariables.push({
        name: decl.name,
        file: path,
        hasValue: decl.hasDefault,
        isExport: false,
        line: decl.line,
      });

      // Track declarations for cross-referencing
      if (!referencedVariablesMap.has(decl.name)) {
        referencedVariablesMap.set(decl.name, {
          name: decl.name,
          files: new Set(),
          lines: new Map(),
          sourceType: "declaration",
        });
      }
      const entry = referencedVariablesMap.get(decl.name)!;
      entry.files.add(path);
      const lines = entry.lines.get(path) ?? [];
      lines.push(decl.line);
      entry.lines.set(path, lines);
    }
  }

  // Scan source files for referenced environment variables
  const sourceExtensions = [
    ".ts",
    ".js",
    ".tsx",
    ".jsx",
    ".py",
    ".go",
    ".rs",
    ".java",
    ".cs",
    ".php",
    ".rb",
    ".dockerfile",
  ];
  const envVarPatterns = [
    // JavaScript/TypeScript: process.env.VARIABLE_NAME
    { pattern: /process\.env\.([A-Z_][A-Z0-9_]*)/g, sourceType: "code-reference" as const },
    // JavaScript/TypeScript: process.env["VARIABLE_NAME"] or process.env['VARIABLE_NAME']
    {
      pattern: /process\.env\[["']([A-Z_][A-Z0-9_]*)["']\]/g,
      sourceType: "code-reference" as const,
    },
    // Vite/React: import.meta.env.VARIABLE_NAME
    { pattern: /import\.meta\.env\.([A-Z_][A-Z0-9_]*)/g, sourceType: "public-client" as const },
    // Python: os.getenv("VARIABLE_NAME") or os.getenv('VARIABLE_NAME')
    { pattern: /os\.getenv\(["']([A-Z_][A-Z0-9_]*)["']\)/g, sourceType: "code-reference" as const },
    // Python: os.environ["VARIABLE_NAME"] or os.environ['VARIABLE_NAME']
    {
      pattern: /os\.environ\[["']([A-Z_][A-Z0-9_]*)["']\]/g,
      sourceType: "code-reference" as const,
    },
    // Python: os.getenv("VARIABLE_NAME", default)
    {
      pattern: /os\.getenv\(["']([A-Z_][A-Z0-9_]*)["']\s*,/g,
      sourceType: "code-reference" as const,
    },
    // Dockerfile: ${VARIABLE_NAME} or $VARIABLE_NAME in ARG/ENV context
    { pattern: /\$\{([A-Z_][A-Z0-9_]*)\}/g, sourceType: "code-reference" as const },
    { pattern: /\$([A-Z_][A-Z0-9_]*)/g, sourceType: "code-reference" as const },
  ];

  for (const entry of fileInventory.entries) {
    if (entry.isDirectory) continue;
    if (!sourceExtensions.includes(entry.extension)) continue;
    if (entry.size > 1024 * 1024) continue; // Skip files larger than 1MB

    try {
      const text = safeReadTextSync(entry.absolutePath);
      for (const { pattern, sourceType } of envVarPatterns) {
        let match;
        while ((match = pattern.exec(text)) !== null) {
          const varName = match[1]!;
          if (!referencedVariablesMap.has(varName)) {
            referencedVariablesMap.set(varName, {
              name: varName,
              files: new Set(),
              lines: new Map(),
              sourceType,
            });
          }
          const ref = referencedVariablesMap.get(varName)!;
          ref.files.add(entry.relativePath);
          const lines = ref.lines.get(entry.relativePath) ?? [];
          const lineNumber = text.substring(0, match.index).split(/\r?\n/).length;
          lines.push(lineNumber);
          ref.lines.set(entry.relativePath, lines);
        }
      }
    } catch {
      // Ignore read errors
    }
  }

  // Convert to EnvironmentVariableReference[]
  const publicPrefixes = ["NEXT_PUBLIC_", "VITE_", "REACT_APP_", "PUBLIC_"];
  const referencedVariables: EnvironmentVariableReference[] = [];

  for (const [, ref] of referencedVariablesMap) {
    const isPublic = publicPrefixes.some((prefix) => ref.name.startsWith(prefix));
    const referencedIn: FileLocation[] = [];
    for (const file of ref.files) {
      const lines = ref.lines.get(file) ?? [];
      for (const line of lines) {
        referencedIn.push({ relativePath: file, line });
      }
    }
    const declaredIn: FileLocation[] = [];
    // Find declarations for this variable
    for (const decl of declaredVariables) {
      if (decl.name === ref.name) {
        declaredIn.push({ relativePath: decl.file, line: decl.line });
      }
    }

    const refObj: EnvironmentVariableReference = {
      name: ref.name,
      referencedIn: Object.freeze(referencedIn),
      isPublic,
      sourceFiles: Object.freeze(Array.from(ref.files)),
      evidence: [],
      ...(declaredIn.length > 0 ? { declaredIn: Object.freeze(declaredIn) } : {}),
    };
    referencedVariables.push(refObj);
  }

  let publicPrefixedCount = 0;
  for (const ref of referencedVariables) {
    if (ref.isPublic) publicPrefixedCount++;
  }

  // Determine declaration discovery status
  let declarationDiscoveryStatus: "complete" | "partial" | "not-inspected";
  if (environmentFiles.length === 0) {
    declarationDiscoveryStatus = "not-inspected";
  } else if (declaredVariables.length === 0) {
    declarationDiscoveryStatus = "partial";
  } else {
    declarationDiscoveryStatus = "complete";
  }

  return {
    referencedVariables: Object.freeze(referencedVariables),
    declaredVariables: Object.freeze(declaredVariables),
    environmentFiles: Object.freeze(environmentFiles),
    publicPrefixedCount,
    declarationDiscoveryStatus,
    evidence: [],
  };
}

export function aggregateContainers(
  _fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
): ContainerIntelligence[] {
  const containers: ContainerIntelligence[] = [];

  for (const [path, dockerfile] of parsedFiles.dockerfile) {
    const stages: DockerfileStage[] = dockerfile.stages.map((stage) => {
      const s: DockerfileStage = {
        index: stage.index,
        baseImage: stage.baseImage,
        instructions: stage.instructions.map((instruction) =>
          instruction.instruction === "ENV" || instruction.instruction === "ARG"
            ? { ...instruction, value: splitEnv(instruction.value) }
            : instruction,
        ),
        ...(stage.name !== undefined ? { name: stage.name } : {}),
      };
      return s;
    });
    const instructions = dockerfile.instructions as unknown as Array<{
      readonly value: string;
      readonly instruction: string;
    }>;

    function splitValue(value: string | undefined, separator: string | RegExp): string[] {
      if (value === undefined) return [];
      return value.split(separator);
    }

    function parsePort(part: string): number {
      const portPart = part.split("/")[0];
      return portPart !== undefined ? parseInt(portPart, 10) : NaN;
    }

    function splitEnv(value: string | undefined): string {
      if (value === undefined) return "";
      const envPart = value.split(/[=\s]/, 1)[0];
      return envPart !== undefined ? envPart : "";
    }

    const exposedPorts: number[] = [];
    for (const instr of instructions) {
      if (instr.instruction === "EXPOSE") {
        const parts = splitValue(instr.value, /\s+/);
        for (const part of parts) {
          const port = parsePort(part);
          if (!isNaN(port)) exposedPorts.push(port);
        }
      }
    }

    const volumes: string[] = [];
    for (const instr of instructions) {
      if (instr.instruction === "VOLUME") {
        const parts = splitValue(instr.value, /\s+/);
        volumes.push(...parts);
      }
    }

    const environmentVariables: string[] = [];
    for (const instr of instructions) {
      if (instr.instruction === "ENV") {
        const value = splitEnv(instr.value);
        environmentVariables.push(value);
      }
    }

    const buildArgs: string[] = [];
    for (const instr of instructions) {
      if (instr.instruction === "ARG") {
        const value = splitEnv(instr.value);
        buildArgs.push(value);
      }
    }

    const healthCheck = dockerfile.instructions.find((i) => i.instruction === "HEALTHCHECK")?.value;
    const user = dockerfile.instructions.find((i) => i.instruction === "USER")?.value;
    const workingDirectory = dockerfile.instructions.find(
      (i) => i.instruction === "WORKDIR",
    )?.value;
    const entryPoint = dockerfile.instructions.find((i) => i.instruction === "ENTRYPOINT")?.value;
    const command = dockerfile.instructions.find((i) => i.instruction === "CMD")?.value;

    const dockerfileIntel: DockerfileIntelligence = {
      path,
      stages,
      baseImages: stages.map((s) => s.baseImage),
      exposedPorts,
      volumes,
      environmentVariables,
      buildArgs,
      evidence: [
        createEvidence(
          "docker-instruction",
          path,
          `Dockerfile with ${stages.length} stage(s)`,
          "container-detector",
          { relativePath: path },
        ),
      ],
    };
    if (healthCheck) dockerfileIntel.healthCheck = healthCheck;
    if (user) dockerfileIntel.user = user;
    if (workingDirectory) dockerfileIntel.workingDirectory = workingDirectory;
    if (entryPoint) dockerfileIntel.entryPoint = entryPoint;
    if (command) dockerfileIntel.command = command;

    containers.push({
      dockerfiles: [dockerfileIntel],
      composeFiles: [],
      evidence: [],
    });
  }

  // Parse Docker Compose files
  for (const [path, composeResult] of parsedFiles.compose) {
    const services: ComposeServiceIntelligence[] = [];
    for (const [serviceName, serviceConfig] of Object.entries(composeResult.services)) {
      const ports: ComposePortMapping[] = [];
      if (serviceConfig.ports) {
        for (const portConfig of serviceConfig.ports) {
          if (typeof portConfig === "object" && portConfig !== null && "target" in portConfig) {
            const pc = portConfig as { target: number; published?: number; protocol?: string };
            const portMapping: ComposePortMapping = {
              container: pc.target,
              ...(pc.published !== undefined ? { host: pc.published } : {}),
              ...(pc.protocol ? { protocol: pc.protocol as "tcp" | "udp" } : {}),
            };
            ports.push(portMapping);
          } else if (typeof portConfig === "string") {
            const parts = portConfig.split(":");
            if (parts.length === 2) {
              const hostPort = parseInt(parts[0]!, 10);
              const portMapping: ComposePortMapping = {
                container: parseInt(parts[1]!, 10),
                ...(!isNaN(hostPort) ? { host: hostPort } : {}),
              };
              ports.push(portMapping);
            } else {
              ports.push({ container: parseInt(portConfig, 10) });
            }
          } else {
            // Skip unknown port configuration formats
          }
        }
      }

      const environment: string[] = [];
      if (serviceConfig.environment) {
        if (Array.isArray(serviceConfig.environment)) {
          for (const envVar of serviceConfig.environment) {
            environment.push(envVar.split("=", 1)[0] ?? "");
          }
        } else {
          environment.push(...Object.keys(serviceConfig.environment));
        }
      }

      const envFile: string[] = [];
      if (serviceConfig.env_file) {
        if (Array.isArray(serviceConfig.env_file)) {
          envFile.push(...serviceConfig.env_file);
        } else {
          envFile.push(serviceConfig.env_file);
        }
      }

      const volumes: string[] = [];
      if (serviceConfig.volumes) {
        volumes.push(...serviceConfig.volumes);
      }

      const dependsOn: string[] = [];
      if (serviceConfig.depends_on) {
        if (Array.isArray(serviceConfig.depends_on)) {
          dependsOn.push(...serviceConfig.depends_on);
        } else {
          for (const depName of Object.keys(serviceConfig.depends_on)) {
            dependsOn.push(depName);
          }
        }
      }

      const networks: string[] = [];
      if (serviceConfig.networks) {
        if (Array.isArray(serviceConfig.networks)) {
          networks.push(...serviceConfig.networks);
        } else {
          networks.push(...Object.keys(serviceConfig.networks));
        }
      }

      let healthCheck: ComposeHealthCheckIntelligence | undefined;
      if (serviceConfig.healthcheck) {
        const hc = serviceConfig.healthcheck;
        healthCheck = {
          test: Array.isArray(hc.test) ? hc.test : hc.test ? [hc.test] : [],
          ...(hc.interval ? { interval: hc.interval } : {}),
          ...(hc.timeout ? { timeout: hc.timeout } : {}),
          ...(hc.retries !== undefined ? { retries: hc.retries } : {}),
          ...(hc.start_period ? { startPeriod: hc.start_period } : {}),
        };
      }

      const restart = serviceConfig.restart;
      const command = Array.isArray(serviceConfig.command)
        ? serviceConfig.command.join(" ")
        : serviceConfig.command;
      const entryPoint = Array.isArray(serviceConfig.entrypoint)
        ? serviceConfig.entrypoint.join(" ")
        : serviceConfig.entrypoint;
      const workingDirectory = serviceConfig.working_dir;
      const user = serviceConfig.user;

      let build: ComposeBuildIntelligence | undefined;
      if (serviceConfig.build) {
        if (typeof serviceConfig.build === "string") {
          build = { context: serviceConfig.build };
        } else {
          build = {
            context: serviceConfig.build.context ?? ".",
            ...(serviceConfig.build.dockerfile
              ? { dockerfile: serviceConfig.build.dockerfile }
              : {}),
            ...(serviceConfig.build.args ? { args: Object.keys(serviceConfig.build.args) } : {}),
            ...(serviceConfig.build.target ? { target: serviceConfig.build.target } : {}),
          };
        }
      }

      const service: ComposeServiceIntelligence = {
        name: serviceName,
        ports,
        environment,
        volumes,
        dependsOn,
        networks,
        evidence: [
          createEvidence(
            "compose-service",
            path,
            `Service ${serviceName} in ${path}`,
            "container-detector",
            { relativePath: path },
          ),
        ],
        ...(serviceConfig.image ? { image: serviceConfig.image } : {}),
        ...(build ? { build } : {}),
        ...(envFile.length > 0 ? { envFile } : {}),
        ...(healthCheck ? { healthCheck } : {}),
        ...(restart ? { restart } : {}),
        ...(command ? { command } : {}),
        ...(entryPoint ? { entryPoint } : {}),
        ...(workingDirectory ? { workingDirectory } : {}),
        ...(user ? { user } : {}),
      };

      services.push(service);
    }

    const networks: ComposeNetworkIntelligence[] = [];
    if (composeResult.networks) {
      for (const [name, config] of Object.entries(composeResult.networks)) {
        if (config) {
          networks.push({
            name,
            ...(config.driver ? { driver: config.driver } : {}),
            ...(config.external !== undefined ? { external: config.external } : {}),
          });
        } else {
          networks.push({ name });
        }
      }
    }

    const volumes: ComposeVolumeIntelligence[] = [];
    if (composeResult.volumes) {
      for (const [name, config] of Object.entries(composeResult.volumes)) {
        if (config) {
          volumes.push({
            name,
            ...(config.driver ? { driver: config.driver } : {}),
            ...(config.external !== undefined ? { external: config.external } : {}),
          });
        } else {
          volumes.push({ name });
        }
      }
    }

    const composeIntel: ComposeIntelligence = {
      path,
      services,
      networks,
      volumes,
      evidence: [
        createEvidence(
          "compose-service",
          path,
          `Docker Compose file with ${services.length} service(s)`,
          "container-detector",
          { relativePath: path },
        ),
      ],
      ...(composeResult.version ? { version: composeResult.version } : {}),
    };

    // Find or create container entry for this compose file
    const existingContainerIndex = containers.findIndex((c) =>
      c.composeFiles.some((cf) => cf.path === path),
    );
    if (existingContainerIndex >= 0) {
      const existingContainer = containers[existingContainerIndex]!;
      containers[existingContainerIndex] = {
        ...existingContainer,
        composeFiles: [...existingContainer.composeFiles, composeIntel],
      };
    } else {
      containers.push({
        dockerfiles: [],
        composeFiles: [composeIntel],
        evidence: [],
      });
    }
  }

  return containers;
}

export function aggregateDatabases(
  _fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
  dependencies: DependencyIntelligence[],
): DatabaseIntelligence[] {
  const dbs: DatabaseIntelligence[] = [];
  const depNames = new Set(dependencies.map((d) => d.name.toLowerCase()));

  const dbSignatures: Array<{
    technology: DatabaseIntelligence["technology"];
    category: DatabaseIntelligence["category"];
    clients: string[];
    orms: string[];
    envVars: string[];
    composeImages: string[];
  }> = [
    {
      technology: "postgresql",
      category: "relational",
      clients: ["pg", "postgres", "pg-promise"],
      orms: ["prisma", "typeorm", "sequelize", "drizzle", "knex"],
      envVars: ["DATABASE_URL", "PGHOST", "POSTGRES_HOST"],
      composeImages: ["postgres", "postgresql", "timescaledb", "postgis"],
    },
    {
      technology: "mysql",
      category: "relational",
      clients: ["mysql2", "mysql"],
      orms: ["prisma", "typeorm", "sequelize", "drizzle", "knex"],
      envVars: ["DATABASE_URL", "MYSQL_HOST"],
      composeImages: ["mysql", "mariadb", "percona"],
    },
    {
      technology: "mariadb",
      category: "relational",
      clients: ["mysql2", "mysql"],
      orms: ["prisma", "typeorm", "sequelize", "drizzle", "knex"],
      envVars: ["DATABASE_URL", "MARIADB_HOST"],
      composeImages: ["mariadb"],
    },
    {
      technology: "mongodb",
      category: "document",
      clients: ["mongodb", "mongoose"],
      orms: ["mongoose"],
      envVars: ["MONGODB_URI", "MONGO_URL"],
      composeImages: ["mongo", "mongodb"],
    },
    {
      technology: "redis",
      category: "cache",
      clients: ["redis", "ioredis"],
      orms: [],
      envVars: ["REDIS_URL", "REDIS_HOST"],
      composeImages: ["redis", "valkey", "keyval"],
    },
    {
      technology: "valkey",
      category: "cache",
      clients: ["redis", "ioredis"],
      orms: [],
      envVars: ["VALKEY_URL", "REDIS_URL"],
      composeImages: ["valkey"],
    },
    {
      technology: "sqlite",
      category: "relational",
      clients: ["better-sqlite3", "sqlite3"],
      orms: ["prisma", "typeorm", "sequelize", "drizzle", "knex"],
      envVars: ["DATABASE_URL"],
      composeImages: [],
    },
  ];

  // Track which databases have been detected via compose to avoid duplicates
  const composeDetectedTechs = new Set<DatabaseIntelligence["technology"]>();

  // First, detect from Docker Compose service images
  for (const [composePath, composeResult] of parsedFiles.compose) {
    for (const [serviceName, serviceConfig] of Object.entries(composeResult.services)) {
      const image = serviceConfig.image;
      if (!image) continue;

      // Normalize image name (remove tag/digest/registry prefix)
      const imageName = image.split("/").pop()?.split(":")[0]?.split("@")[0]?.toLowerCase() ?? "";

      for (const sig of dbSignatures) {
        const matchedImage = sig.composeImages.find((dbImage) =>
          imageName.includes(dbImage.toLowerCase()),
        );
        if (matchedImage && !composeDetectedTechs.has(sig.technology)) {
          composeDetectedTechs.add(sig.technology);

          const evidence: Evidence[] = [
            createEvidence(
              "compose-service",
              composePath,
              `Docker Compose service "${serviceName}" uses ${sig.technology} image: ${image}`,
              "database-detector",
              { relativePath: composePath },
            ),
          ];

          const db: DatabaseIntelligence = {
            id: `compose-${sig.technology}`,
            technology: sig.technology,
            category: sig.category,
            configurationFiles: [composePath],
            environmentVariables: sig.envVars,
            evidence,
            confidence: CONFIDENCE_MEDIUM,
          } as DatabaseIntelligence;
          dbs.push(db);
        }
      }
    }
  }

  // Then, detect from dependencies (clients/ORMs)
  for (const sig of dbSignatures) {
    // Skip if already detected via compose
    if (composeDetectedTechs.has(sig.technology)) continue;

    const hasClient = sig.clients.some((c) => depNames.has(c));
    const hasOrm = sig.orms.some((o) => depNames.has(o));

    if (hasClient || hasOrm) {
      const evidence: Evidence[] = [];
      if (hasClient) {
        for (const client of sig.clients) {
          if (depNames.has(client)) {
            evidence.push(
              createEvidence(
                "dependency",
                "package.json",
                `Database client: ${client}`,
                "database-detector",
                { relativePath: "package.json" },
              ),
            );
          }
        }
      }
      if (hasOrm) {
        for (const orm of sig.orms) {
          if (depNames.has(orm)) {
            evidence.push(
              createEvidence("dependency", "package.json", `ORM: ${orm}`, "database-detector", {
                relativePath: "package.json",
              }),
            );
          }
        }
      }

      const client = hasClient ? sig.clients.find((c) => depNames.has(c)) : undefined;
      const orm = hasOrm ? sig.orms.find((o) => depNames.has(o)) : undefined;

      const db: DatabaseIntelligence = {
        id: sig.technology,
        technology: sig.technology,
        category: sig.category,
        configurationFiles: [],
        environmentVariables: sig.envVars,
        evidence,
        confidence:
          hasClient && hasOrm
            ? CONFIDENCE_HIGH
            : hasClient || hasOrm
              ? CONFIDENCE_MEDIUM
              : CONFIDENCE_LOW,
        ...(client !== undefined ? { client: client as DatabaseIntelligence["client"] } : {}),
        ...(orm !== undefined ? { orm: orm as DatabaseIntelligence["orm"] } : {}),
      } as DatabaseIntelligence;
      dbs.push(db);
    }
  }

  return dbs;
}

export function aggregateInfrastructure(
  fileInventory: FileInventory,
  _parsedFiles: ParsedFileCache,
): InfrastructureIntelligence[] {
  const infra: InfrastructureIntelligence[] = [];

  const nginxConf = fileInventory.entries.find(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "nginx.conf" ||
        e.relativePath.endsWith(".nginx.conf") ||
        (e.relativePath.startsWith("nginx-") && e.relativePath.endsWith(".conf"))),
  );
  if (nginxConf) {
    infra.push({
      id: "nginx",
      technology: "nginx",
      category: "reverse-proxy",
      configurationFiles: [nginxConf.relativePath],
      services: [],
      evidence: [
        createEvidence(
          "config-file",
          nginxConf.relativePath,
          "Nginx configuration detected",
          "infrastructure-detector",
          { relativePath: nginxConf.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const caddyConf = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "Caddyfile",
  );
  if (caddyConf) {
    infra.push({
      id: "caddy",
      technology: "caddy",
      category: "reverse-proxy",
      configurationFiles: [caddyConf.relativePath],
      services: [],
      evidence: [
        createEvidence(
          "config-file",
          caddyConf.relativePath,
          "Caddy configuration detected",
          "infrastructure-detector",
          { relativePath: caddyConf.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  return infra;
}

export function aggregateDeployments(
  fileInventory: FileInventory,
  _parsedFiles: ParsedFileCache,
): DeploymentIntelligence[] {
  const deployments: DeploymentIntelligence[] = [];

  const composeFiles = fileInventory.entries.filter(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "compose.yaml" ||
        e.relativePath === "compose.yml" ||
        e.relativePath === "docker-compose.yaml" ||
        e.relativePath === "docker-compose.yml" ||
        (e.relativePath.startsWith("compose.") &&
          (e.relativePath.endsWith(".yaml") || e.relativePath.endsWith(".yml"))) ||
        (e.relativePath.startsWith("docker-compose.") &&
          (e.relativePath.endsWith(".yaml") || e.relativePath.endsWith(".yml")))),
  );
  if (composeFiles.length > 0) {
    deployments.push({
      id: "docker-compose",
      platform: "docker-compose",
      configurationFiles: composeFiles.map((f) => f.relativePath),
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          composeFiles[0]!.relativePath,
          `${composeFiles.length} Docker Compose file(s) detected`,
          "deployment-detector",
          { relativePath: composeFiles[0]!.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const vercelConfig = fileInventory.entries.find(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "vercel.json" || e.relativePath === ".vercel/output.json"),
  );
  if (vercelConfig) {
    deployments.push({
      id: "vercel",
      platform: "vercel",
      configurationFiles: [vercelConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          vercelConfig.relativePath,
          "Vercel configuration detected",
          "deployment-detector",
          { relativePath: vercelConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const netlifyConfig = fileInventory.entries.find(
    (e) =>
      !e.isDirectory &&
      (e.relativePath === "netlify.toml" ||
        e.relativePath === "_redirects" ||
        e.relativePath === "_headers"),
  );
  if (netlifyConfig) {
    deployments.push({
      id: "netlify",
      platform: "netlify",
      configurationFiles: [netlifyConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          netlifyConfig.relativePath,
          "Netlify configuration detected",
          "deployment-detector",
          { relativePath: netlifyConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const railwayConfig = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "railway.json",
  );
  if (railwayConfig) {
    deployments.push({
      id: "railway",
      platform: "railway",
      configurationFiles: [railwayConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          railwayConfig.relativePath,
          "Railway configuration detected",
          "deployment-detector",
          { relativePath: railwayConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const nixpacksConfig = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "nixpacks.toml",
  );
  if (nixpacksConfig) {
    deployments.push({
      id: "nixpacks",
      platform: "nixpacks",
      configurationFiles: [nixpacksConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          nixpacksConfig.relativePath,
          "Nixpacks configuration detected",
          "deployment-detector",
          { relativePath: nixpacksConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const renderConfig = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "render.yaml",
  );
  if (renderConfig) {
    deployments.push({
      id: "render",
      platform: "render",
      configurationFiles: [renderConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          renderConfig.relativePath,
          "Render configuration detected",
          "deployment-detector",
          { relativePath: renderConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const flyConfig = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === "fly.toml",
  );
  if (flyConfig) {
    deployments.push({
      id: "fly",
      platform: "fly",
      configurationFiles: [flyConfig.relativePath],
      environmentVariables: [],
      evidence: [
        createEvidence(
          "config-file",
          flyConfig.relativePath,
          "Fly.io configuration detected",
          "deployment-detector",
          { relativePath: flyConfig.relativePath },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  return deployments;
}

export function aggregateCicd(
  fileInventory: FileInventory,
  _parsedFiles: ParsedFileCache,
): CicdIntelligence[] {
  const cicd: CicdIntelligence[] = [];

  const githubWorkflows = fileInventory.entries.filter(
    (e) =>
      !e.isDirectory &&
      e.relativePath.startsWith(".github/workflows/") &&
      (e.relativePath.endsWith(".yml") || e.relativePath.endsWith(".yaml")),
  );
  if (githubWorkflows.length > 0) {
    cicd.push({
      id: "github-actions",
      provider: "github-actions",
      workflowFiles: githubWorkflows.map((w) => w.relativePath),
      workflows: [],
      evidence: [
        createEvidence(
          "config-file",
          ".github/workflows/",
          `${githubWorkflows.length} GitHub Actions workflow(s) detected`,
          "cicd-detector",
          { relativePath: ".github/workflows/" },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  const gitlabCi = fileInventory.entries.find(
    (e) => !e.isDirectory && e.relativePath === ".gitlab-ci.yml",
  );
  if (gitlabCi) {
    cicd.push({
      id: "gitlab-ci",
      provider: "gitlab-ci",
      workflowFiles: [gitlabCi.relativePath],
      workflows: [],
      evidence: [
        createEvidence(
          "config-file",
          ".gitlab-ci.yml",
          "GitLab CI configuration detected",
          "cicd-detector",
          { relativePath: ".gitlab-ci.yml" },
        ),
      ],
      confidence: CONFIDENCE_HIGH,
    });
  }

  return cicd;
}

export function createServiceIntelligence(
  id: string,
  name: string,
  role: ServiceRole,
  relativePath: string,
  languages: readonly LanguageDetection[],
  frameworks: readonly FrameworkDetection[],
  declaredPorts: readonly number[],
  environmentVariables: readonly EnvironmentVariableReference[],
  dependencies: readonly DependencyIntelligence[],
  databases: readonly DatabaseIntelligence[],
  containerConfig: ContainerIntelligence | undefined,
  deploymentConfig: DeploymentIntelligence | undefined,
  infrastructure: readonly InfrastructureIntelligence[],
  evidence: readonly Evidence[],
  confidence: Confidence,
  runtime: RuntimeDetection | undefined,
  buildCommand: string | undefined,
  startCommand: string | undefined,
  packageManager: PackageManagerInfo | undefined,
): ServiceIntelligence {
  const service: ServiceIntelligence = {
    id,
    name,
    role,
    relativePath,
    languages,
    frameworks,
    declaredPorts,
    environmentVariables,
    dependencies,
    databases,
    caches: [],
    infrastructure,
    evidence,
    confidence,
    ...(runtime !== undefined ? { runtime } : {}),
    ...(buildCommand !== undefined ? { buildCommand } : {}),
    ...(startCommand !== undefined ? { startCommand } : {}),
    ...(packageManager !== undefined ? { packageManager } : {}),
    ...(containerConfig !== undefined ? { containerConfig } : {}),
    ...(deploymentConfig !== undefined ? { deploymentConfig } : {}),
  };
  return service;
}

export function aggregateServices(
  applications: ApplicationIntelligence[],
  databases: DatabaseIntelligence[],
  containers: ContainerIntelligence[],
  infrastructure: InfrastructureIntelligence[],
): ServiceIntelligence[] {
  return applications.map((app) =>
    createServiceIntelligence(
      app.id,
      app.name,
      mapApplicationTypeToServiceRole(app.type),
      app.relativePath,
      app.languages,
      app.frameworks,
      app.declaredPorts,
      app.environmentVariables,
      app.dependencies,
      databases.filter((db) => db.owningService === app.id),
      containers[0],
      app.deploymentConfig,
      infrastructure,
      app.evidence,
      app.confidence,
      app.runtime,
      app.buildCommand,
      app.startCommand,
      app.packageManager,
    ),
  );
}

export function mapApplicationTypeToServiceRole(type: ApplicationType): ServiceRole {
  switch (type) {
    case "frontend":
      return "frontend";
    case "backend":
      return "backend";
    case "fullstack":
      return "fullstack";
    case "worker":
      return "worker";
    case "library":
      return "shared-library";
    case "cli":
      return "cli";
    default:
      return "unknown";
  }
}

export function aggregateRelationships(
  services: ServiceIntelligence[],
  containers: ContainerIntelligence[],
): ServiceRelationship[] {
  return inferRelationships(services, containers);
}

export function aggregateEvidence(
  detectorResults: Map<string, DetectorResult<unknown>>,
): DiscoveryEvidence[] {
  const evidence: DiscoveryEvidence[] = [];

  for (const [detectorId, result] of detectorResults) {
    const allEvidences: Evidence[] = [];
    for (const detection of result.detections) {
      if (detection && typeof detection === "object" && "evidence" in detection) {
        const det = detection as { evidence?: Evidence[] };
        if (det.evidence) {
          allEvidences.push(...det.evidence);
        }
      }
    }

    if (allEvidences.length > 0) {
      evidence.push({
        detectorId,
        category: detectorId.split("-")[0] as DetectorCategory,
        evidences: allEvidences,
        timestamp: new Date().toISOString(),
      });
    }
  }

  return evidence;
}

export function aggregateIntelligence(
  fileInventory: FileInventory,
  parsedFiles: ParsedFileCache,
  detectorResults: Map<string, DetectorResult<unknown>>,
  warnings: ScannerWarning[],
  scanMetadata: ScanMetadata,
  _projectRoot: string,
  discoveredApplications?: ApplicationIntelligence[],
): ProjectIntelligence {
  const languages = aggregateLanguages(fileInventory, parsedFiles);
  const frameworks = aggregateFrameworks(fileInventory, parsedFiles);
  const runtimes = aggregateRuntimes(fileInventory, parsedFiles);
  const packageManagers = aggregatePackageManagers(fileInventory, parsedFiles);
  const rootDependencies = aggregateDependencies(fileInventory, parsedFiles);
  const applications =
    discoveredApplications ??
    aggregateApplications(
      fileInventory,
      parsedFiles,
      languages,
      frameworks,
      runtimes,
      packageManagers,
      rootDependencies,
    );
  const databases = aggregateDatabases(fileInventory, parsedFiles, rootDependencies);
  const environment = aggregateEnvironment(fileInventory, parsedFiles);
  const containers = aggregateContainers(fileInventory, parsedFiles);
  const infrastructure = aggregateInfrastructure(fileInventory, parsedFiles);
  const deployments = aggregateDeployments(fileInventory, parsedFiles);
  const cicd = aggregateCicd(fileInventory, parsedFiles);
  const services = aggregateServices(applications, databases, containers, infrastructure);
  const relationships = aggregateRelationships(services, containers);
  const evidence = aggregateEvidence(detectorResults);
  const project = createProjectIdentity(fileInventory, parsedFiles);

  // Aggregate project-level dependencies from all discovered applications
  // plus root package.json if it exists and has dependencies
  let dependencies: DependencyIntelligence[];
  if (discoveredApplications) {
    const appDeps = aggregateProjectDependencies(discoveredApplications);
    // Merge with root dependencies, preserving application ownership
    // Root dependencies get "root" as owningApplication if not already set
    const rootDepsWithOwnership = rootDependencies.map((dep) => ({
      ...dep,
      owningApplication: dep.owningApplication ?? "root",
    }));
    dependencies = appDeps.some((dep) => dep.manifestPath === "package.json")
      ? appDeps
      : [...appDeps, ...rootDepsWithOwnership];
  } else {
    dependencies = rootDependencies;
  }

  return {
    schemaVersion: "1.0.0",
    project,
    scan: scanMetadata,
    languages,
    frameworks,
    runtimes,
    packageManagers,
    applications,
    services,
    dependencies,
    databases,
    environment,
    infrastructure,
    containers,
    deployments,
    cicd,
    relationships,
    evidence,
    warnings,
  };
}
