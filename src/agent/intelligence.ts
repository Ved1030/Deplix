import { stripVTControlCharacters } from "node:util";
import { redactSecrets } from "../security/secrets.js";
import type { ProjectIntelligence } from "../scanner/types/index.js";

export function safeText(text: string): string {
  return redactSecrets(
    stripVTControlCharacters(text)
      .replace(/\t/g, "    ")
      .replace(/(?!\n)[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ""),
  ).replace(
    /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
    "[REDACTED]",
  );
}

export interface Report {
  title: string;
  sections: readonly { label: string; rows: readonly string[] }[];
}

export function report(title: string, sections: Report["sections"]): Report {
  return {
    title: safeText(title),
    sections: sections.map(({ label, rows }) => ({
      label: safeText(label),
      rows: rows.length
        ? [
            ...rows.slice(0, 150).map((row) => safeText(row).slice(0, 600)),
            ...(rows.length > 150 ? [`${rows.length - 150} more entries`] : []),
          ]
        : ["None detected"],
    })),
  };
}

export type IntelligenceCommand =
  | "project"
  | "apps"
  | "frameworks"
  | "dependencies"
  | "env"
  | "docker"
  | "infrastructure"
  | "database"
  | "runtime";

const FRAMEWORK_LABELS: Readonly<Record<string, string>> = {
  nextjs: "Next.js",
  react: "React",
  vue: "Vue",
  nuxt: "Nuxt",
  sveltekit: "SvelteKit",
  nestjs: "NestJS",
  fastapi: "FastAPI",
  "spring-boot": "Spring Boot",
  "aws-elastic-beanstalk": "AWS Elastic Beanstalk",
  "aws-ecs": "AWS ECS",
  "aws-lambda": "AWS Lambda",
  "google-cloud-run": "Google Cloud Run",
  "azure-static-web-apps": "Azure Static Web Apps",
  "azure-container-apps": "Azure Container Apps",
  "digitalocean-app-platform": "DigitalOcean App Platform",
  "cloudflare-pages": "Cloudflare Pages",
  "docker-compose": "Docker Compose",
  "docker-swarm": "Docker Swarm",
  "github-actions": "GitHub Actions",
  "gitlab-ci": "GitLab CI",
  "azure-pipelines": "Azure Pipelines",
  "bitbucket-pipelines": "Bitbucket Pipelines",
  "travis-ci": "Travis CI",
  "reverse-proxy": "Reverse proxy",
  "process-manager": "Process manager",
  "node-modules": "Node modules",
  typescript: "TypeScript",
  javascript: "JavaScript",
  json: "JSON",
  yaml: "YAML",
  html: "HTML",
  css: "CSS",
  dockerfile: "Dockerfile",
  node: "Node.js",
  cli: "CLI",
  sdk: "SDK",
  postgresql: "PostgreSQL",
  mysql: "MySQL",
  mongodb: "MongoDB",
  mariadb: "MariaDB",
  mssql: "MSSQL",
  sqlite: "SQLite",
  dynamodb: "DynamoDB",
  planetscale: "PlanetScale",
  kubernetes: "Kubernetes",
  terraform: "Terraform",
  cloudformation: "CloudFormation",
  nginx: "Nginx",
  traefik: "Traefik",
  haproxy: "HAProxy",
  envoy: "Envoy",
  pm2: "PM2",
  csharp: "C#",
  cpp: "C++",
  php: "PHP",
  golang: "Go",
  vercel: "Vercel",
  netlify: "Netlify",
  render: "Render",
  railway: "Railway",
  heroku: "Heroku",
  flyio: "Fly.io",
  fly: "Fly.io",
  vps: "VPS",
  jenkins: "Jenkins",
  circleci: "CircleCI",
  drone: "Drone",
  woodpecker: "Woodpecker",
};

function displayName(value: string): string {
  const label = FRAMEWORK_LABELS[value];
  if (label) return label;
  return value
    .split(/[-\s]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function frameworkNames(frameworks: readonly { framework: string }[]): string[] {
  return unique(frameworks.map((entry) => displayName(entry.framework)));
}

function scanDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "unknown";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function completionLabel(status: ProjectIntelligence["scan"]["completionStatus"]): string {
  switch (status) {
    case "complete":
      return "Scan completed";
    case "partial-failure":
      return "Scan completed with partial results";
    case "resource-limit":
      return "Scan stopped at a resource limit";
    case "timeout":
      return "Scan timed out";
    case "cancelled":
      return "Scan cancelled";
    case "failed":
      return "Scan failed";
  }
}

function aligned(label: string, value: string): string {
  return `${label.padEnd(18)}${value}`;
}

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function intelligenceReport(
  data: ProjectIntelligence,
  name: IntelligenceCommand,
  argument = "",
): Report | string {
  const appNameWidth = Math.min(
    28,
    Math.max(8, ...data.applications.map((app) => (app.name || app.relativePath).length)),
  );
  const applicationRows = data.applications.map((app) => {
    const label = app.name || app.relativePath || app.id;
    const frameworks = frameworkNames(app.frameworks).join(", ") || "Unclassified";
    return `${label.padEnd(appNameWidth)}  ${frameworks}`;
  });
  const detections = [...data.frameworks, ...data.applications.flatMap((app) => app.frameworks)];
  const webFrameworks = frameworkNames(
    detections.filter(
      ({ category }) =>
        category === "frontend" || category === "backend" || category === "fullstack",
    ),
  );
  const cliLibraries = frameworkNames(detections.filter(({ category }) => category === "cli"));
  const applicationSummary = data.applications.map((app) => {
    const label = app.name || app.relativePath || app.id;
    const type = app.type === "unknown" ? "Unclassified" : displayName(app.type);
    const detected = frameworkNames(app.frameworks);
    return [label, type, ...(detected.length ? [detected.join(", ")] : [])].join(" · ");
  });
  const rootFrameworks = frameworkNames(data.frameworks);
  const runtime = unique([
    ...data.runtimes.map((entry) => `${displayName(entry.runtime)} ${entry.version ?? ""}`.trim()),
    ...data.applications.flatMap((app) =>
      app.runtime
        ? [`${displayName(app.runtime.runtime)} ${app.runtime.version ?? ""}`.trim()]
        : [],
    ),
  ]);
  const managers = unique([
    ...data.packageManagers.map((entry) => entry.name),
    ...data.applications.flatMap((app) => (app.packageManager ? [app.packageManager.name] : [])),
  ]);
  const databases = unique(data.databases.map((entry) => displayName(entry.technology)));
  const infrastructure = [
    ...data.infrastructure.map((entry) => displayName(entry.technology)),
    ...data.deployments.map((entry) => displayName(entry.platform)),
    ...data.cicd.map((entry) => displayName(entry.provider)),
  ];
  const dockerfiles = data.containers.flatMap((container) =>
    container.dockerfiles.map((file) => file.path),
  );
  const composeFiles = data.containers.flatMap((container) => container.composeFiles);
  const proxies = unique(
    data.infrastructure
      .filter((entry) => entry.category === "reverse-proxy")
      .map((entry) => displayName(entry.technology)),
  );
  const deploymentPlatforms = unique(data.deployments.map((entry) => displayName(entry.platform)));
  const cicdProviders = unique(data.cicd.map((entry) => displayName(entry.provider)));
  const env = data.environment;
  switch (name) {
    case "apps":
      return report("Applications", [{ label: "Discovered", rows: applicationSummary }]);
    case "frameworks":
      return report("Frameworks", [
        {
          label: "Root project",
          rows: rootFrameworks.length ? rootFrameworks : ["None detected at the root"],
        },
        {
          label: "Applications",
          rows: applicationRows,
        },
      ]);
    case "runtime":
      return report("Runtime", [
        { label: "Runtimes", rows: runtime },
        { label: "Package managers", rows: managers },
      ]);
    case "database":
      return report("Databases", [{ label: "Technologies", rows: databases }]);
    case "infrastructure":
      return report("Infrastructure", [{ label: "Services and deployment", rows: infrastructure }]);
    case "env":
      return report("Environment", [
        {
          label: "Referenced names",
          rows: env.referencedVariables.map(
            (entry) => `${entry.name}${entry.isPublic ? " (public-prefixed)" : ""}`,
          ),
        },
        {
          label: `Declared names (${env.declarationDiscoveryStatus})`,
          rows: env.declaredVariables.map((entry) => entry.name),
        },
      ]);
    case "docker":
      return report("Docker", [
        { label: "Dockerfiles", rows: dockerfiles },
        {
          label: "Compose files and services",
          rows: composeFiles.flatMap((file) => [
            file.path,
            ...file.services.map(
              (service) => `  ${service.name}${service.image ? ` · ${service.image}` : ""}`,
            ),
          ]),
        },
      ]);
    case "dependencies": {
      const scope = argument.toLowerCase();
      const exact = data.applications.filter((app) =>
        [app.id, app.relativePath, app.name].some((value) => value.toLowerCase() === scope),
      );
      const matches = exact.length
        ? exact
        : data.applications.filter(
            (app) =>
              app.type === scope ||
              ((scope === "frontend" || scope === "backend") && app.type === "fullstack"),
          );
      if (scope && matches.length !== 1) {
        const candidates = matches.length ? matches : data.applications;
        const choices = candidates.slice(0, 12).map((app) => app.relativePath);
        return choices.length
          ? `Which application? Try /dependencies with one of: ${choices.join(", ")}.`
          : "No applications were discovered.";
      }
      const app = matches[0];
      const dependencies = app?.dependencies ?? data.dependencies;
      const nameWidth = Math.min(
        32,
        Math.max(8, ...dependencies.map((entry) => entry.name.length)),
      );
      const versionWidth = Math.min(
        18,
        Math.max(6, ...dependencies.map((entry) => entry.declaredVersion.length)),
      );
      return report("Dependencies", [
        {
          label: `${app?.name ?? "Workspace"} · ${dependencies.length}`,
          rows: dependencies.map(
            (entry) =>
              `${entry.name.padEnd(nameWidth)}  ${entry.declaredVersion.padEnd(versionWidth)}  ${entry.category}${entry.owningApplication ? `  [${entry.owningApplication}]` : ""}`,
          ),
        },
      ]);
    }
    case "project":
      return report("Project intelligence", [
        {
          label: data.project.name ?? "Workspace",
          rows: [
            data.project.projectRoot,
            `${countLabel(data.applications.length, "application")} · ${countLabel(data.dependencies.length, "dependency", "dependencies")}`,
            aligned(
              "Languages",
              data.languages.map((entry) => displayName(entry.language)).join(", ") ||
                "None detected",
            ),
          ],
        },
        { label: "Applications", rows: applicationSummary },
        {
          label: "Frameworks and runtime",
          rows: [
            ...(webFrameworks.length ? [aligned("Web frameworks", webFrameworks.join(", "))] : []),
            ...(cliLibraries.length ? [aligned("CLI libraries", cliLibraries.join(", "))] : []),
            aligned("Runtime", runtime.join(", ") || "Unknown"),
            aligned("Package manager", managers.join(", ") || "Unknown"),
          ],
        },
        {
          label: "Infrastructure",
          rows: [
            ...(databases.length ? [aligned("Database", databases.join(", "))] : []),
            ...(dockerfiles.length || composeFiles.length
              ? [
                  aligned(
                    "Containers",
                    [
                      dockerfiles.length ? "Docker" : "",
                      composeFiles.length ? "Docker Compose" : "",
                    ]
                      .filter(Boolean)
                      .join(", "),
                  ),
                ]
              : []),
            ...(proxies.length ? [aligned("Reverse proxy", proxies.join(", "))] : []),
            ...(deploymentPlatforms.length
              ? [aligned("Deployment", deploymentPlatforms.join(", "))]
              : []),
            ...(cicdProviders.length ? [aligned("CI/CD", cicdProviders.join(", "))] : []),
            ...(data.infrastructure.length || data.deployments.length || data.cicd.length
              ? []
              : ["None detected"]),
          ],
        },
        {
          label: "Environment",
          rows: [
            `${env.referencedVariables.length} referenced · ${env.declaredVariables.length} declared · ${env.publicPrefixedCount} public-prefixed`,
          ],
        },
        {
          label: "Scan summary",
          rows: [
            `${completionLabel(data.scan.completionStatus)} in ${scanDuration(data.scan.durationMs)}`,
            `${countLabel(data.scan.uniqueFilesInspected, "file")} inspected · 0 files modified`,
            `${data.scan.filesDiscovered} discovered · ${data.scan.filesParsed} parsed · ${data.scan.filesSkipped} skipped`,
            `${countLabel(data.scan.detectorsExecuted, "detector")} · ${countLabel(data.scan.detectorFailures, "failure")}`,
          ],
        },
      ]);
  }
}
