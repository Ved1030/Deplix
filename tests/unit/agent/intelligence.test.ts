import { describe, expect, it } from "vitest";
import { intelligenceReport } from "../../../src/agent/intelligence.js";
import type {
  ApplicationIntelligence,
  FrameworkDetection,
  ProjectIntelligence,
} from "../../../src/scanner/types/index.js";

function framework(name: string, category = "frontend"): FrameworkDetection {
  return {
    framework: name,
    category,
    confidence: 0.9,
    evidence: [],
    configurationFiles: [],
    entryPoints: [],
  } as unknown as FrameworkDetection;
}

function application(overrides: Record<string, unknown> = {}): ApplicationIntelligence {
  return {
    id: "web",
    name: "Web",
    type: "frontend",
    relativePath: "apps/web",
    languages: [],
    frameworks: [framework("nextjs"), framework("react")],
    runtime: {
      runtime: "node",
      version: "22",
      confidence: 0.9,
      evidence: [],
      configurationFiles: [],
      declaredIn: [],
    },
    packageManager: { name: "pnpm", confidence: 0.9, evidence: [] },
    declaredPorts: [],
    environmentVariables: [],
    dependencies: [
      {
        name: "react",
        declaredVersion: "^19.0.0",
        category: "production",
        manifestPath: "package.json",
        owningApplication: "web",
        technologyTags: [],
        evidence: [],
        isUsed: true,
      },
    ],
    evidence: [],
    confidence: 0.9,
    ...overrides,
  } as unknown as ApplicationIntelligence;
}

function intelligence(overrides: Partial<ProjectIntelligence> = {}): ProjectIntelligence {
  return {
    schemaVersion: "1",
    project: { name: "Demo", projectRoot: "/repo", hasPackageJson: true },
    scan: {
      schemaVersion: "1",
      scannedAt: "2026-01-01T00:00:00.000Z",
      projectRoot: "/repo",
      durationMs: 12,
      filesDiscovered: 7,
      filesParsed: 6,
      filesScannedForEnv: 2,
      uniqueFilesInspected: 5,
      filesSkipped: 1,
      directoriesInspected: 3,
      detectorsExecuted: 9,
      detectorsSkipped: 0,
      detectorsTotal: 9,
      detectorFailures: 0,
      bytesRead: 1024,
      completionStatus: "complete",
      partialResults: false,
    },
    languages: [
      {
        language: "typescript",
        role: "primary",
        confidence: 0.9,
        evidence: [],
        fileCount: 3,
        primaryExtensions: [".ts"],
      },
    ],
    frameworks: [framework("react")],
    runtimes: [
      {
        runtime: "node",
        version: "22",
        confidence: 0.9,
        evidence: [],
        configurationFiles: [],
        declaredIn: [],
      },
    ],
    packageManagers: [{ name: "pnpm", confidence: 0.9, evidence: [] }],
    applications: [application()],
    services: [],
    dependencies: [],
    databases: [
      {
        id: "pg",
        technology: "postgresql",
        category: "relational",
        configurationFiles: [],
        environmentVariables: [],
        evidence: [],
        confidence: 0.9,
      },
    ],
    environment: {
      referencedVariables: [
        {
          name: "DATABASE_URL",
          referencedIn: [],
          sourceFiles: [],
          isPublic: false,
          evidence: [],
        },
        {
          name: "NEXT_PUBLIC_API",
          referencedIn: [],
          sourceFiles: [],
          isPublic: true,
          evidence: [],
        },
      ],
      declaredVariables: [
        { name: "DATABASE_URL", file: ".env", hasValue: false, isExport: false, line: 1 },
      ],
      environmentFiles: [],
      publicPrefixedCount: 1,
      declarationDiscoveryStatus: "complete",
      evidence: [],
    },
    infrastructure: [
      {
        id: "proxy",
        technology: "nginx",
        category: "reverse-proxy",
        configurationFiles: [],
        services: [],
        evidence: [],
        confidence: 0.9,
      },
    ],
    containers: [
      {
        dockerfiles: [
          {
            path: "Dockerfile",
            stages: [],
            baseImages: [],
            exposedPorts: [],
            volumes: [],
            environmentVariables: [],
            buildArgs: [],
            evidence: [],
          },
        ],
        composeFiles: [
          {
            path: "compose.yaml",
            services: [
              {
                name: "web",
                image: "nginx:latest",
                ports: [],
                environment: [],
                volumes: [],
                dependsOn: [],
                networks: [],
                evidence: [],
              },
            ],
            networks: [],
            volumes: [],
            evidence: [],
          },
        ],
        evidence: [],
      },
    ],
    deployments: [
      {
        id: "vercel",
        platform: "vercel",
        configurationFiles: [],
        environmentVariables: [],
        evidence: [],
        confidence: 0.9,
      },
    ],
    cicd: [
      {
        id: "actions",
        provider: "github-actions",
        workflowFiles: [],
        workflows: [],
        evidence: [],
        confidence: 0.9,
      },
    ],
    relationships: [],
    evidence: [],
    warnings: [],
    ...overrides,
  } as unknown as ProjectIntelligence;
}

function projectText(data: ProjectIntelligence): string {
  const result = intelligenceReport(data, "project");
  if (typeof result === "string") throw new Error(result);
  return result.sections.flatMap((section) => [section.label, ...section.rows]).join("\n");
}

describe("intelligence reports", () => {
  it("builds the project hierarchy with aggregated framework labels", () => {
    const text = projectText(intelligence());
    expect(text).toContain("Demo");
    expect(text).toContain("Next.js, React");
    expect(text).toContain("Applications");
    expect(text).toContain("Database          PostgreSQL");
    expect(text).toContain("Containers        Docker, Docker Compose");
    expect(text).toContain("Reverse proxy     Nginx");
    expect(text).toContain("Deployment        Vercel");
    expect(text).toContain("CI/CD             GitHub Actions");
    expect(text).toContain("2 referenced · 1 declared · 1 public-prefixed");
    expect(text).toContain("Scan completed in 12 ms");
    expect(text).toContain("5 files inspected · 0 files modified");
  });

  it("labels an individual CLI application without describing its libraries as web frameworks", () => {
    const text = projectText(
      intelligence({
        frameworks: [],
        applications: [
          application({ name: "deplix", type: "cli", frameworks: [framework("commander", "cli")] }),
        ],
        dependencies: application().dependencies,
      }),
    );
    expect(text).toContain("1 application · 1 dependency");
    expect(text).toContain("deplix · CLI · Commander");
    expect(text).toContain("CLI libraries     Commander");
    expect(text).toContain("Node.js 22");
    expect(text).not.toContain("Web frameworks");
  });

  it("describes every scan completion status truthfully", () => {
    const cases: Array<[ProjectIntelligence["scan"]["completionStatus"], string]> = [
      ["complete", "Scan completed"],
      ["partial-failure", "Scan completed with partial results"],
      ["resource-limit", "Scan stopped at a resource limit"],
      ["timeout", "Scan timed out"],
      ["cancelled", "Scan cancelled"],
      ["failed", "Scan failed"],
    ];
    for (const [status, label] of cases) {
      const data = intelligence();
      data.scan.completionStatus = status;
      if (status === "timeout") data.scan.durationMs = 1500;
      expect(projectText(data)).toContain(label);
    }
    const invalid = intelligence();
    invalid.scan.durationMs = Number.NaN;
    expect(projectText(invalid)).toContain("unknown");
  });

  it("shows applications with their own frameworks and dependency scopes", () => {
    const apps = intelligenceReport(intelligence(), "apps");
    if (typeof apps === "string") throw new Error(apps);
    expect(apps.sections[0]?.rows[0]).toBe("Web · Frontend · Next.js, React");

    const scoped = intelligenceReport(intelligence(), "dependencies", "apps/web");
    if (typeof scoped === "string") throw new Error(scoped);
    expect(scoped.sections[0]?.label).toContain("Web · 1");
    expect(scoped.sections[0]?.rows[0]).toContain("react");
    expect(scoped.sections[0]?.rows[0]).toContain("^19.0.0");
    expect(scoped.sections[0]?.rows[0]).toContain("[web]");

    const ambiguous = intelligenceReport(
      intelligence({
        applications: [
          application({ id: "web", relativePath: "apps/web" }),
          application({ id: "api", relativePath: "apps/api" }),
        ],
      }),
      "dependencies",
      "frontend",
    );
    expect(typeof ambiguous).toBe("string");
    expect(ambiguous).toContain("Which application?");

    const empty = intelligenceReport(intelligence({ applications: [] }), "dependencies", "web");
    expect(empty).toBe("No applications were discovered.");
  });

  it("reports frameworks separately for the root project and applications", () => {
    const result = intelligenceReport(intelligence(), "frameworks");
    if (typeof result === "string") throw new Error(result);
    expect(result.sections[0]?.label).toBe("Root project");
    expect(result.sections[0]?.rows).toEqual(["React"]);
    expect(result.sections[1]?.rows[0]).toMatch(/^Web\s+Next\.js, React$/);

    const empty = intelligenceReport(
      intelligence({
        frameworks: [],
        applications: [application({ frameworks: [] })],
      }),
      "frameworks",
    );
    if (typeof empty === "string") throw new Error(empty);
    expect(empty.sections[0]?.rows).toEqual(["None detected at the root"]);
    expect(empty.sections[1]?.rows[0]).toMatch(/^Web\s+Unclassified$/);
  });

  it("renders runtime, database, infrastructure, environment and docker views", () => {
    const data = intelligence();
    const runtime = intelligenceReport(data, "runtime");
    if (typeof runtime === "string") throw new Error(runtime);
    expect(runtime.sections.flatMap((section) => section.rows)).toEqual(["Node.js 22", "pnpm"]);

    const database = intelligenceReport(data, "database");
    if (typeof database === "string") throw new Error(database);
    expect(database.sections[0]?.rows).toEqual(["PostgreSQL"]);

    const infrastructure = intelligenceReport(data, "infrastructure");
    if (typeof infrastructure === "string") throw new Error(infrastructure);
    expect(infrastructure.sections[0]?.rows).toEqual(["Nginx", "Vercel", "GitHub Actions"]);

    const env = intelligenceReport(data, "env");
    if (typeof env === "string") throw new Error(env);
    expect(env.sections[0]?.rows).toContain("NEXT_PUBLIC_API (public-prefixed)");
    expect(env.sections[1]?.label).toContain("Declared names (complete)");

    const docker = intelligenceReport(data, "docker");
    if (typeof docker === "string") throw new Error(docker);
    expect(docker.sections[0]?.rows).toEqual(["Dockerfile"]);
    expect(docker.sections[1]?.rows).toEqual(["compose.yaml", "  web · nginx:latest"]);
  });

  it("degrades empty sections to a truthful empty state", () => {
    const data = intelligence({
      frameworks: [],
      applications: [],
      databases: [],
      infrastructure: [],
      containers: [],
      deployments: [],
      cicd: [],
      environment: {
        referencedVariables: [],
        declaredVariables: [],
        environmentFiles: [],
        publicPrefixedCount: 0,
        declarationDiscoveryStatus: "not-inspected",
        evidence: [],
      },
    });
    const text = projectText(data);
    expect(text).toContain("None detected");
    expect(text).toContain("0 applications");
  });
});
