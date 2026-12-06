import type { CancellationToken } from "../../cli/utils/cancellation.js";

export type { CancellationToken } from "../../cli/utils/cancellation.js";

export interface DetectorIdentity {
  readonly id: string;
  readonly name: string;
  readonly category: DetectorCategory;
  readonly version: string;
}

export type DetectorCategory =
  | "language"
  | "framework"
  | "package-manager"
  | "dependency"
  | "runtime"
  | "database"
  | "environment"
  | "container"
  | "infrastructure"
  | "deployment"
  | "cicd"
  | "monorepo"
  | "service";

export interface DetectorApplicability {
  readonly requiredFiles?: readonly string[];
  readonly requiredPaths?: readonly string[];
  readonly requiredExtensions?: readonly string[];
  readonly requiredDependencies?: readonly string[];
  readonly requiredManifests?: readonly string[];
}

export interface DetectorContext {
  readonly projectRoot: string;
  readonly fileInventory: FileInventory;
  readonly parsedFiles: ParsedFileCache;
  readonly cancellationToken: CancellationToken;
  readonly config: ScannerConfig;
}

export interface DetectorResult<T = unknown> {
  readonly detectorId: string;
  readonly detections: readonly T[];
  readonly warnings: readonly ScannerWarning[];
  readonly errors: readonly DetectorError[];
  readonly executionTimeMs: number;
}

export interface DetectorError {
  readonly code: string;
  readonly message: string;
  readonly filePath?: string;
  readonly cause?: unknown;
  readonly detectorId?: string;
}

export interface ScannerWarning {
  readonly code: string;
  readonly message: string;
  readonly detectorId?: string;
  readonly filePath?: string;
}

export interface FileMetadata {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly size: number;
  readonly extension: string;
  readonly isDirectory: false;
  readonly modifiedAt: number;
}

export interface DirectoryMetadata {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly isDirectory: true;
}

export type InventoryEntry = FileMetadata | DirectoryMetadata;

export interface FileInventory {
  readonly projectRoot: string;
  readonly entries: readonly InventoryEntry[];
  readonly filesByExtension: ReadonlyMap<string, readonly FileMetadata[]>;
  readonly filesByDirectory: ReadonlyMap<string, readonly FileMetadata[]>;
  readonly stats: InventoryStats;
}

export interface InventoryStats {
  totalFiles: number;
  totalDirectories: number;
  totalBytes: number;
  scannedDirectories: number;
  skippedEntries: number;
  errors: number;
}

export interface ParsedFileCache {
  readonly json: ReadonlyMap<string, unknown>;
  readonly yaml: ReadonlyMap<string, unknown>;
  readonly toml: ReadonlyMap<string, unknown>;
  readonly env: ReadonlyMap<string, EnvFileResult>;
  readonly dockerfile: ReadonlyMap<string, DockerfileResult>;
  readonly compose: ReadonlyMap<string, ComposeParseResult>;
}

export interface EnvFileResult {
  readonly variables: readonly EnvVariable[];
  readonly declarations: readonly EnvDeclaration[];
  readonly parseErrors: readonly string[];
}

export interface EnvVariable {
  readonly name: string;
  readonly hasValue: boolean;
  readonly isExport: boolean;
  readonly line: number;
}

export interface EnvDeclaration {
  readonly name: string;
  readonly hasDefault: boolean;
  readonly interpolated?: true;
  readonly line: number;
}

export interface DockerfileResult {
  readonly stages: readonly DockerfileStage[];
  readonly instructions: readonly DockerInstruction[];
  readonly parseErrors: readonly string[];
}

export interface DockerfileStage {
  readonly index: number;
  readonly baseImage: string;
  readonly name?: string;
  readonly instructions: readonly DockerInstruction[];
}

export interface DockerInstruction {
  readonly instruction: string;
  readonly value: string;
  readonly line: number;
}

export interface ScanOptions {
  readonly projectRoot: string;
  readonly config: ScannerConfig;
  readonly cancellationToken: CancellationToken;
  readonly enabledDetectors?: readonly string[];
  readonly disabledDetectors?: readonly string[];
  readonly progressCallback?: (progress: ScanProgress) => void;
}

export interface ScannerConfig {
  readonly projectIgnoreMatcher?: (relativePath: string, isDirectory: boolean) => boolean;
  readonly maxFileSize: number;
  readonly maxFiles: number;
  readonly maxDirectoryDepth: number;
  readonly maxTotalBytesRead: number;
  readonly maxConcurrency: number;
  readonly scanTimeoutMs: number;
  readonly ignoredDirectories: readonly string[];
  readonly ignoredFiles: readonly string[];
  readonly enableEnvironmentDiscovery: boolean;
  readonly environmentDiscoveryPolicy: "safe" | "full" | "none";
}

export interface ScanProgress {
  readonly phase: ScanPhase;
  readonly currentDetector?: string;
  readonly filesProcessed: number;
  readonly totalFiles: number;
  readonly detectorsCompleted: number;
  readonly detectorsTotal: number;
  readonly elapsedMs: number;
}

export type ScanPhase =
  | "initializing"
  | "discovery"
  | "parsing"
  | "discovering-applications"
  | "detecting"
  | "aggregating"
  | "completed"
  | "failed"
  | "cancelled";

export interface ScanMetadata {
  schemaVersion: string;
  scannedAt: string;
  projectRoot: string;
  durationMs: number;
  filesDiscovered: number;
  filesParsed: number;
  filesScannedForEnv: number;
  uniqueFilesInspected: number;
  filesSkipped: number;
  directoriesInspected: number;
  detectorsExecuted: number;
  detectorsSkipped: number;
  detectorsTotal: number;
  detectorFailures: number;
  bytesRead: number;
  completionStatus: ScanCompletionStatus;
  partialResults: boolean;
}

export type ScanCompletionStatus =
  "complete" | "timeout" | "cancelled" | "partial-failure" | "resource-limit" | "failed";

export interface ProjectIdentity {
  name?: string;
  version?: string;
  readonly projectRoot: string;
  readonly hasPackageJson: boolean;
  packageManager?: PackageManagerInfo;
}

export interface PackageManagerInfo {
  readonly name: PackageManagerName;
  version?: string;
  lockfilePath?: string;
  workspaceRoot?: string;
  readonly confidence: Confidence;
  readonly evidence: readonly Evidence[];
}

export type PackageManagerName =
  | "npm"
  | "pnpm"
  | "yarn"
  | "bun"
  | "pip"
  | "poetry"
  | "uv"
  | "pipenv"
  | "maven"
  | "gradle"
  | "cargo"
  | "go-modules"
  | "composer"
  | "bundler"
  | "pub"
  | "unknown";

export type Confidence = number & { readonly __brand: unique symbol };

export function confidence(value: number): Confidence {
  if (value < 0 || value > 1 || !Number.isFinite(value)) {
    throw new RangeError("Confidence must be a finite number between 0 and 1");
  }
  return value as Confidence;
}

export const CONFIDENCE_HIGH = confidence(0.9);
export const CONFIDENCE_MEDIUM = confidence(0.6);
export const CONFIDENCE_LOW = confidence(0.3);

export interface Evidence {
  readonly type: EvidenceType;
  readonly source: string;
  readonly detail: string;
  location?: FileLocation;
  readonly detectorId: string;
}

export type EvidenceType =
  | "file-extension"
  | "manifest-field"
  | "dependency"
  | "config-file"
  | "source-import"
  | "directory-structure"
  | "script-command"
  | "lockfile-entry"
  | "env-reference"
  | "docker-instruction"
  | "compose-service"
  | "workspaces-field"
  | "package-manager-field"
  | "engine-field"
  | "build-output"
  | "static-analysis";

export interface FileLocation {
  relativePath: string;
  line?: number;
  column?: number;
}

export interface LanguageDetection {
  readonly language: LanguageName;
  readonly role: LanguageRole;
  readonly confidence: Confidence;
  readonly evidence: readonly Evidence[];
  readonly fileCount: number;
  readonly primaryExtensions: readonly string[];
}

export type LanguageName =
  | "typescript"
  | "javascript"
  | "python"
  | "java"
  | "go"
  | "rust"
  | "php"
  | "csharp"
  | "ruby"
  | "kotlin"
  | "dart"
  | "swift"
  | "cpp"
  | "c"
  | "scala"
  | "clojure"
  | "elixir"
  | "haskell"
  | "lua"
  | "perl"
  | "r"
  | "shell"
  | "sql"
  | "html"
  | "css"
  | "json"
  | "yaml"
  | "toml"
  | "dockerfile"
  | "makefile"
  | "cmake"
  | "gradle"
  | "maven"
  | "unknown";

export type LanguageRole = "primary" | "secondary" | "configuration" | "test" | "build";

export interface FrameworkDetection {
  readonly framework: FrameworkName;
  readonly category: FrameworkCategory;
  readonly confidence: Confidence;
  readonly evidence: readonly Evidence[];
  version?: string;
  readonly configurationFiles: readonly string[];
  readonly entryPoints: readonly string[];
  owningApplication?: string;
}

export type FrameworkName =
  | "react"
  | "nextjs"
  | "vite"
  | "vue"
  | "nuxt"
  | "angular"
  | "svelte"
  | "sveltekit"
  | "astro"
  | "express"
  | "fastify"
  | "nestjs"
  | "koa"
  | "hono"
  | "fastapi"
  | "flask"
  | "django"
  | "spring-boot"
  | "gin"
  | "echo"
  | "fiber"
  | "actix-web"
  | "axum"
  | "laravel"
  | "symfony"
  | "rails"
  | "sinatra"
  | "phoenix"
  | "commander"
  | "@clack/prompts"
  | "yargs"
  | "oclif"
  | "caporal"
  | "vorpal"
  | "unknown";

export type FrameworkCategory =
  "frontend" | "backend" | "fullstack" | "build-tool" | "testing" | "utility" | "cli" | "unknown";

export interface RuntimeDetection {
  readonly runtime: RuntimeName;
  version?: string;
  readonly confidence: Confidence;
  readonly evidence: readonly Evidence[];
  readonly configurationFiles: readonly string[];
  readonly declaredIn: readonly RuntimeSource[];
}

export type RuntimeName =
  | "node"
  | "bun"
  | "deno"
  | "python"
  | "java"
  | "go"
  | "rust"
  | "php"
  | "dotnet"
  | "ruby"
  | "unknown";

export type RuntimeSource =
  | "package-json-engines"
  | "nvmrc"
  | "node-version"
  | "python-version"
  | "dockerfile"
  | "pyproject-toml"
  | "go-mod"
  | "cargo-toml"
  | "pom-xml"
  | "build-gradle"
  | "csproj"
  | "tool-versions"
  | "mise-toml"
  | "runtime-txt"
  | "procfile";

export interface DependencyIntelligence {
  readonly name: string;
  readonly declaredVersion: string;
  readonly resolvedVersion?: string;
  readonly category: DependencyCategory;
  readonly manifestPath: string;
  readonly owningApplication?: string;
  readonly technologyTags: readonly string[];
  readonly evidence: readonly Evidence[];
  readonly isUsed: boolean;
}

export type DependencyCategory =
  "production" | "development" | "peer" | "optional" | "workspace" | "bundled";

export interface ApplicationIntelligence {
  readonly id: string;
  readonly name: string;
  readonly type: ApplicationType;
  readonly relativePath: string;
  readonly languages: readonly LanguageDetection[];
  readonly frameworks: readonly FrameworkDetection[];
  runtime?: RuntimeDetection;
  packageManager?: PackageManagerInfo;
  buildCommand?: string;
  startCommand?: string;
  devCommand?: string;
  entryPoint?: string;
  buildOutputDirectory?: string;
  readonly declaredPorts: readonly number[];
  readonly environmentVariables: readonly EnvironmentVariableReference[];
  readonly dependencies: readonly DependencyIntelligence[];
  containerConfig?: ContainerIntelligence;
  deploymentConfig?: DeploymentIntelligence;
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
}

export type ApplicationType =
  | "frontend"
  | "backend"
  | "fullstack"
  | "worker"
  | "library"
  | "cli"
  | "sdk"
  | "shared-package"
  | "workspace-coordinator"
  | "infrastructure-only"
  | "mobile"
  | "desktop"
  | "unknown";

export interface EnvironmentVariableReference {
  readonly name: string;
  readonly referencedIn: readonly FileLocation[];
  readonly declaredIn?: readonly FileLocation[];
  readonly isPublic: boolean;
  readonly sourceFiles: readonly string[];
  readonly evidence: readonly Evidence[];
}

export interface DatabaseIntelligence {
  readonly id: string;
  readonly technology: DatabaseTechnology;
  readonly category: DatabaseCategory;
  client?: DatabaseClient;
  orm?: ORMTechnology;
  managedService?: ManagedDatabaseService;
  readonly configurationFiles: readonly string[];
  readonly environmentVariables: readonly string[];
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
  owningService?: string;
}

export type DatabaseTechnology =
  | "postgresql"
  | "mysql"
  | "mariadb"
  | "mongodb"
  | "sqlite"
  | "mssql"
  | "redis"
  | "valkey"
  | "memcached"
  | "cassandra"
  | "dynamodb"
  | "firebase"
  | "supabase"
  | "neon"
  | "planetscale"
  | "unknown";

export type DatabaseCategory =
  | "relational"
  | "document"
  | "key-value"
  | "cache"
  | "search"
  | "graph"
  | "time-series"
  | "unknown";

export type DatabaseClient =
  | "pg"
  | "pg-promise"
  | "mysql2"
  | "mongodb-driver"
  | "redis-client"
  | "ioredis"
  | "prisma"
  | "mongoose"
  | "sequelize"
  | "typeorm"
  | "drizzle"
  | "knex"
  | "sqlalchemy"
  | "django-orm"
  | "entity-framework"
  | "gorm"
  | "sqlx"
  | "diesel"
  | "unknown";

export type ORMTechnology =
  | "prisma"
  | "mongoose"
  | "sequelize"
  | "typeorm"
  | "drizzle"
  | "knex"
  | "sqlalchemy"
  | "django-orm"
  | "entity-framework"
  | "gorm"
  | "sqlx"
  | "diesel"
  | "objection"
  | "bookshelf"
  | "waterline"
  | "unknown";

export type ManagedDatabaseService =
  | "supabase"
  | "firebase"
  | "neon"
  | "planetscale"
  | "rds"
  | "cloud-sql"
  | "cosmos-db"
  | "dynamodb"
  | "atlas"
  | "unknown";

export interface ContainerIntelligence {
  readonly dockerfiles: readonly DockerfileIntelligence[];
  readonly composeFiles: readonly ComposeIntelligence[];
  readonly dockerignore?: string;
  readonly evidence: readonly Evidence[];
}

export interface DockerfileIntelligence {
  readonly path: string;
  readonly stages: readonly DockerStageIntelligence[];
  readonly baseImages: readonly string[];
  readonly exposedPorts: readonly number[];
  readonly volumes: readonly string[];
  readonly environmentVariables: readonly string[];
  readonly buildArgs: readonly string[];
  healthCheck?: string;
  user?: string;
  workingDirectory?: string;
  entryPoint?: string;
  command?: string;
  readonly evidence: readonly Evidence[];
}

export interface DockerStageIntelligence {
  readonly index: number;
  readonly name?: string;
  readonly baseImage: string;
  readonly instructions: readonly DockerInstruction[];
}

export interface ComposeIntelligence {
  readonly path: string;
  readonly version?: string;
  readonly services: readonly ComposeServiceIntelligence[];
  readonly networks: readonly ComposeNetworkIntelligence[];
  readonly volumes: readonly ComposeVolumeIntelligence[];
  readonly evidence: readonly Evidence[];
}

export interface ComposeServiceIntelligence {
  readonly name: string;
  readonly image?: string;
  readonly build?: ComposeBuildIntelligence;
  readonly ports: readonly ComposePortMapping[];
  readonly environment: readonly string[];
  readonly envFile?: readonly string[];
  readonly volumes: readonly string[];
  readonly dependsOn: readonly string[];
  readonly networks: readonly string[];
  readonly healthCheck?: ComposeHealthCheckIntelligence;
  readonly restart?: string;
  readonly command?: string;
  readonly entryPoint?: string;
  readonly workingDirectory?: string;
  readonly user?: string;
  readonly evidence: readonly Evidence[];
}

export interface ComposeBuildIntelligence {
  readonly context: string;
  readonly dockerfile?: string;
  readonly args?: readonly string[];
  readonly target?: string;
}

export interface ComposePortMapping {
  readonly host?: number | string;
  readonly container: number;
  readonly protocol?: "tcp" | "udp";
}

export interface ComposeNetworkIntelligence {
  readonly name: string;
  readonly driver?: string;
  readonly external?: boolean;
}

export interface ComposeVolumeIntelligence {
  readonly name: string;
  readonly driver?: string;
  readonly external?: boolean;
}

export interface ComposeHealthCheckIntelligence {
  readonly test: readonly string[];
  readonly interval?: string;
  readonly timeout?: string;
  readonly retries?: number;
  readonly startPeriod?: string;
}

export interface ComposeParseResult {
  readonly version?: string;
  readonly services: Record<string, ComposeService>;
  readonly networks?: Record<string, ComposeNetwork>;
  readonly volumes?: Record<string, ComposeVolume>;
  readonly parseErrors: readonly string[];
}

export interface ComposeService {
  readonly image?: string;
  readonly build?: ComposeBuild;
  readonly ports?: readonly (ComposePort | string)[];
  readonly environment?: ComposeEnv;
  readonly env_file?: string | string[];
  readonly volumes?: readonly string[];
  readonly depends_on?: string[] | Record<string, ComposeDependsOn>;
  readonly networks?: readonly string[];
  readonly healthcheck?: ComposeHealthCheck;
  readonly restart?: string;
  readonly command?: string | string[];
  readonly entrypoint?: string | string[];
  readonly working_dir?: string;
  readonly user?: string;
}

export interface ComposeBuild {
  readonly context?: string;
  readonly dockerfile?: string;
  readonly args?: Record<string, string>;
  readonly target?: string;
}

export interface ComposePort {
  readonly target: number;
  readonly published?: number;
  readonly protocol?: string;
  readonly mode?: string;
}

export interface ComposeEnv {
  readonly [key: string]: string | undefined;
}

export interface ComposeNetwork {
  readonly driver?: string;
  readonly external?: boolean;
  readonly name?: string;
}

export interface ComposeVolume {
  readonly driver?: string;
  readonly external?: boolean;
  readonly name?: string;
}

export interface ComposeDependsOn {
  readonly condition?: string;
  readonly restart?: boolean;
}

export interface ComposeHealthCheck {
  readonly test?: string | string[];
  readonly interval?: string;
  readonly timeout?: string;
  readonly retries?: number;
  readonly start_period?: string;
}

export interface InfrastructureIntelligence {
  readonly id: string;
  readonly technology: InfrastructureTechnology;
  readonly category: InfrastructureCategory;
  readonly configurationFiles: readonly string[];
  readonly services: readonly InfrastructureService[];
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
}

export type InfrastructureTechnology =
  | "nginx"
  | "caddy"
  | "apache"
  | "traefik"
  | "haproxy"
  | "envoy"
  | "pm2"
  | "systemd"
  | "supervisor"
  | "terraform"
  | "kubernetes"
  | "helm"
  | "ansible"
  | "cloudformation"
  | "pulumi"
  | "unknown";

export type InfrastructureCategory =
  | "reverse-proxy"
  | "process-manager"
  | "orchestration"
  | "iac"
  | "configuration-management"
  | "unknown";

export interface InfrastructureService {
  readonly name: string;
  readonly type: string;
  readonly configuration: readonly string[];
  readonly ports: readonly number[];
  readonly upstreamServices?: readonly string[];
}

export interface DeploymentIntelligence {
  readonly id: string;
  readonly platform: DeploymentPlatform;
  readonly configurationFiles: readonly string[];
  readonly targetEnvironment?: string;
  readonly buildCommand?: string;
  readonly startCommand?: string;
  readonly environmentVariables: readonly string[];
  readonly staticOutputDirectory?: string;
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
}

export type DeploymentPlatform =
  | "vercel"
  | "netlify"
  | "render"
  | "railway"
  | "flyio"
  | "heroku"
  | "cloudflare-pages"
  | "aws-elastic-beanstalk"
  | "aws-ecs"
  | "aws-lambda"
  | "google-cloud-run"
  | "azure-static-web-apps"
  | "azure-container-apps"
  | "digitalocean-app-platform"
  | "vps"
  | "kubernetes"
  | "docker-swarm"
  | "docker-compose"
  | "nixpacks"
  | "fly"
  | "unknown";

export interface CicdIntelligence {
  readonly id: string;
  readonly provider: CicdProvider;
  readonly workflowFiles: readonly string[];
  readonly workflows: readonly CicdWorkflow[];
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
}

export type CicdProvider =
  | "github-actions"
  | "gitlab-ci"
  | "jenkins"
  | "circleci"
  | "azure-pipelines"
  | "bitbucket-pipelines"
  | "travis-ci"
  | "drone"
  | "woodpecker"
  | "unknown";

export interface CicdWorkflow {
  readonly name: string;
  readonly file: string;
  readonly triggers: readonly CicdTrigger[];
  readonly jobs: readonly CicdJob[];
  readonly environmentVariables: readonly string[];
  readonly secretReferences: readonly string[];
}

export type CicdTrigger =
  | { readonly type: "push"; readonly branches?: readonly string[] }
  | { readonly type: "pull-request"; readonly branches?: readonly string[] }
  | { readonly type: "schedule"; readonly cron: string }
  | { readonly type: "workflow-dispatch" }
  | { readonly type: "manual" }
  | { readonly type: "api" }
  | { readonly type: "unknown"; readonly raw: string };

export interface CicdJob {
  readonly name: string;
  readonly runsOn?: string;
  readonly steps: readonly CicdStep[];
  readonly needs?: readonly string[];
  readonly environment?: string;
  readonly timeoutMinutes?: number;
}

export interface CicdStep {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly runScript?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, string>;
}

export interface ServiceIntelligence {
  readonly id: string;
  readonly name: string;
  readonly role: ServiceRole;
  readonly relativePath: string;
  readonly languages: readonly LanguageDetection[];
  readonly frameworks: readonly FrameworkDetection[];
  readonly runtime?: RuntimeDetection;
  readonly packageManager?: PackageManagerInfo;
  readonly buildCommand?: string;
  readonly startCommand?: string;
  readonly declaredPorts: readonly number[];
  readonly environmentVariables: readonly EnvironmentVariableReference[];
  readonly dependencies: readonly DependencyIntelligence[];
  readonly databases: readonly DatabaseIntelligence[];
  readonly caches: readonly DatabaseIntelligence[];
  readonly containerConfig?: ContainerIntelligence;
  readonly deploymentConfig?: DeploymentIntelligence;
  readonly infrastructure: readonly InfrastructureIntelligence[];
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
}

export type ServiceRole =
  | "frontend"
  | "backend"
  | "api"
  | "fullstack"
  | "worker"
  | "database"
  | "cache"
  | "reverse-proxy"
  | "message-queue"
  | "search"
  | "load-balancer"
  | "shared-library"
  | "sidecar"
  | "cli"
  | "unknown";

export interface ServiceRelationship {
  readonly id: string;
  readonly sourceServiceId: string;
  readonly targetServiceId: string;
  readonly type: RelationshipType;
  readonly evidence: readonly Evidence[];
  readonly confidence: Confidence;
  readonly metadata?: Record<string, unknown>;
}

export type RelationshipType =
  | "depends-on"
  | "connects-to"
  | "proxies-to"
  | "shares-database-with"
  | "shares-cache-with"
  | "publishes-to"
  | "consumes-from"
  | "mounts-volume-from"
  | "shares-network-with"
  | "workspace-dependency"
  | "explicit-configuration"
  | "inferred";

export interface DiscoveryEvidence {
  readonly detectorId: string;
  readonly category: DetectorCategory;
  readonly evidences: readonly Evidence[];
  readonly timestamp: string;
}

export interface ProjectIntelligence {
  readonly schemaVersion: string;
  readonly project: ProjectIdentity;
  readonly scan: ScanMetadata;
  readonly languages: readonly LanguageDetection[];
  readonly frameworks: readonly FrameworkDetection[];
  readonly runtimes: readonly RuntimeDetection[];
  readonly packageManagers: readonly PackageManagerDetection[];
  readonly applications: readonly ApplicationIntelligence[];
  readonly services: readonly ServiceIntelligence[];
  readonly dependencies: readonly DependencyIntelligence[];
  readonly databases: readonly DatabaseIntelligence[];
  readonly environment: EnvironmentIntelligence;
  readonly infrastructure: readonly InfrastructureIntelligence[];
  readonly containers: readonly ContainerIntelligence[];
  readonly deployments: readonly DeploymentIntelligence[];
  readonly cicd: readonly CicdIntelligence[];
  readonly relationships: readonly ServiceRelationship[];
  readonly evidence: readonly DiscoveryEvidence[];
  readonly warnings: readonly ScannerWarning[];
}

export interface PackageManagerDetection {
  readonly name: PackageManagerName;
  version?: string;
  lockfilePath?: string;
  workspaceRoot?: string;
  readonly confidence: Confidence;
  readonly evidence: readonly Evidence[];
  workspaceMembers?: readonly WorkspaceMember[];
}

export interface WorkspaceMember {
  readonly name: string;
  readonly relativePath: string;
  readonly packageJsonPath: string;
  readonly dependencies: readonly string[];
  readonly devDependencies: readonly string[];
  readonly isPrivate: boolean;
}

export interface EnvironmentIntelligence {
  readonly referencedVariables: readonly EnvironmentVariableReference[];
  readonly declaredVariables: readonly EnvFileVariable[];
  readonly environmentFiles: readonly EnvFileInfo[];
  readonly publicPrefixedCount: number;
  readonly declarationDiscoveryStatus: "complete" | "partial" | "not-inspected";
  readonly evidence: readonly Evidence[];
}

export interface EnvFileVariable {
  readonly name: string;
  readonly file: string;
  readonly hasValue: boolean;
  readonly isExport: boolean;
  readonly line: number;
}

export interface EnvFileInfo {
  readonly path: string;
  readonly category: EnvFileCategory;
  readonly variableCount: number;
  readonly isExample: boolean;
}

export type EnvFileCategory =
  "production" | "development" | "local" | "example" | "template" | "unknown";

export interface ServiceRelationshipGraph {
  readonly nodes: readonly ServiceIntelligence[];
  readonly edges: readonly ServiceRelationship[];
}

export type { BaseDetector, AbstractDetector, DetectorRegistry } from "../detectors/registry.js";
export { globalDetectorRegistry } from "../detectors/registry.js";
