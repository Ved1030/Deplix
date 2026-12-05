import { describe, expect, it, vi } from "vitest";
import type { HumanOutput } from "../../../../src/cli/output/human.js";
import type { ProjectIntelligence, Confidence } from "../../../../src/scanner/types/index.js";
import { renderScanResults } from "../../../../src/cli/output/scanner.js";

function confidence(value: number): Confidence {
  return value as Confidence;
}

function createMockOutput(): HumanOutput & { writes: string[] } {
  const writes: string[] = [];

  const formatSummary = vi.fn((options: { title: string; items: Record<string, unknown> }) => {
    const lines = [`${options.title || "Summary"}:`];
    for (const [key, value] of Object.entries(options.items)) {
      lines.push(`  ${key}: ${value}`);
    }
    writes.push(lines.join("\n"));
    return lines.join("\n");
  });

  const mockSpinner = {
    setText: vi.fn(),
    succeed: vi.fn(),
    fail: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    spinner: "",
    enabled: true,
    cancelled: false,
    get ora() {
      return null;
    },
  };

  const output = {
    banner: vi.fn(),
    compactBanner: vi.fn(),
    info: vi.fn((text: string) => writes.push(text)),
    success: vi.fn((text: string) => writes.push(text)),
    warning: vi.fn((text: string) => writes.push(text)),
    error: vi.fn((text: string) => writes.push(text)),
    heading: vi.fn((text: string) => writes.push(text)),
    subHeading: vi.fn((text: string) => writes.push(text)),
    muted: vi.fn((text: string) => writes.push(text)),
    keyValue: vi.fn((key: string, value: string) => writes.push(`${key}: ${value}`)),
    bulletList: vi.fn((items: string[]) => writes.push(items.join("\n"))),
    featureStatus: vi.fn((name: string, status: string) => {
      writes.push(`${name}: ${status}`);
    }),
    emptyState: vi.fn(),
    notImplemented: vi.fn(),
    cancelled: vi.fn(),
    table: vi.fn(() => ""),
    keyValueTable: vi.fn(() => ""),
    summary: formatSummary,
    statusDisplay: vi.fn(() => ""),
    statusList: vi.fn(() => ""),
    progressBar: vi.fn(() => ""),
    createSpinner: vi.fn(() => mockSpinner),
    withSpinner: vi.fn(async <T>(_text: string, operation: () => Promise<T>) => operation()),
    writes,
  } as unknown as HumanOutput & { writes: string[] };

  return output;
}

function createMockIntelligence(overrides: Partial<ProjectIntelligence> = {}): ProjectIntelligence {
  const base: ProjectIntelligence = {
    schemaVersion: "1.0.0",
    project: {
      name: "test-project",
      version: "1.0.0",
      projectRoot: "/test/project",
      hasPackageJson: true,
    },
    scan: {
      schemaVersion: "1.0.0",
      scannedAt: new Date().toISOString(),
      projectRoot: "/test/project",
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
    languages: [
      {
        language: "typescript",
        role: "primary",
        confidence: confidence(0.9),
        evidence: [],
        fileCount: 8,
        primaryExtensions: [".ts"],
      },
    ],
    frameworks: [
      {
        framework: "nextjs",
        category: "fullstack",
        confidence: confidence(0.9),
        evidence: [],
        configurationFiles: [],
        entryPoints: [],
      },
    ],
    runtimes: [
      {
        runtime: "node",
        version: "20.0.0",
        confidence: confidence(0.9),
        evidence: [],
        configurationFiles: [],
        declaredIn: ["package-json-engines"],
      },
    ],
    packageManagers: [
      { name: "npm", confidence: confidence(0.9), evidence: [], lockfilePath: "package-lock.json" },
    ],
    applications: [
      {
        id: "root",
        name: "test-project",
        type: "fullstack",
        relativePath: ".",
        languages: [
          {
            language: "typescript",
            role: "primary",
            confidence: confidence(0.9),
            evidence: [],
            fileCount: 8,
            primaryExtensions: [".ts"],
          },
        ],
        frameworks: [
          {
            framework: "nextjs",
            category: "fullstack",
            confidence: confidence(0.9),
            evidence: [],
            configurationFiles: [],
            entryPoints: [],
          },
        ],
        declaredPorts: [],
        environmentVariables: [],
        dependencies: [],
        evidence: [],
        confidence: confidence(0.9),
      },
    ],
    services: [
      {
        id: "root",
        name: "test-project",
        role: "fullstack",
        relativePath: ".",
        languages: [
          {
            language: "typescript",
            role: "primary",
            confidence: confidence(0.9),
            evidence: [],
            fileCount: 8,
            primaryExtensions: [".ts"],
          },
        ],
        frameworks: [
          {
            framework: "nextjs",
            category: "fullstack",
            confidence: confidence(0.9),
            evidence: [],
            configurationFiles: [],
            entryPoints: [],
          },
        ],
        declaredPorts: [],
        environmentVariables: [],
        dependencies: [],
        databases: [],
        caches: [],
        infrastructure: [],
        evidence: [],
        confidence: confidence(0.9),
      },
    ],
    dependencies: [
      {
        name: "next",
        declaredVersion: "14.0.0",
        category: "production",
        manifestPath: "package.json",
        technologyTags: ["nextjs"],
        evidence: [],
        isUsed: true,
      },
    ],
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
  };

  return { ...base, ...overrides };
}

describe("renderScanResults", () => {
  it("renders project overview", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("test-project");
    expect(allOutput).toContain("/test/project");
    expect(allOutput).toContain("Single application");
  });

  it("renders architecture section", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Applications");
    expect(allOutput).toContain("Services");
    expect(allOutput).toContain("Application roots");
  });

  it("renders technology stack", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Languages");
    expect(allOutput).toContain("Frontend");
    expect(allOutput).toContain("Backend");
    expect(allOutput).toContain("Package manager");
  });

  it("renders discovered applications", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("test-project (fullstack)");
    expect(allOutput).toContain("nextjs");
  });

  it("renders discovered services", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("test-project (fullstack)");
  });

  it("renders environment intelligence", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Referenced variables");
    expect(allOutput).toContain("Declared variables");
    expect(allOutput).toContain("Public-prefixed variables");
    expect(allOutput).toContain("Declaration discovery");
  });

  it("renders scan summary", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Files discovered");
    expect(allOutput).toContain("Files parsed");
    expect(allOutput).toContain("Files scanned for env");
    expect(allOutput).toContain("Unique files inspected");
    expect(allOutput).toContain("Detectors run");
    expect(allOutput).toContain("Duration");
  });

  it("handles empty applications", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence({ applications: [], services: [] });

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Single application");
    expect(allOutput).not.toContain("DISCOVERED APPLICATIONS");
  });

  it("handles multiple applications", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence({
      applications: [
        {
          id: "root",
          name: "root-app",
          type: "fullstack",
          relativePath: ".",
          languages: [],
          frameworks: [],
          declaredPorts: [],
          environmentVariables: [],
          dependencies: [],
          evidence: [],
          confidence: confidence(0.5),
        },
        {
          id: "frontend",
          name: "frontend",
          type: "frontend",
          relativePath: "frontend",
          languages: [],
          frameworks: [
            {
              framework: "react",
              category: "frontend",
              confidence: confidence(0.9),
              evidence: [],
              configurationFiles: [],
              entryPoints: [],
            },
          ],
          declaredPorts: [],
          environmentVariables: [],
          dependencies: [],
          evidence: [],
          confidence: confidence(0.9),
        },
      ],
    });

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Multi-application");
    expect(allOutput).toContain("root-app (fullstack)");
    expect(allOutput).toContain("frontend (frontend)");
  });

  it("handles environment variables with public prefix", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence({
      environment: {
        referencedVariables: [
          {
            name: "NEXT_PUBLIC_API_URL",
            referencedIn: [],
            isPublic: true,
            sourceFiles: ["src/app.ts"],
            evidence: [],
          },
          {
            name: "DATABASE_URL",
            referencedIn: [],
            isPublic: false,
            sourceFiles: ["src/db.ts"],
            evidence: [],
          },
        ],
        declaredVariables: [
          { name: "DATABASE_URL", file: ".env", hasValue: true, isExport: false, line: 1 },
        ],
        environmentFiles: [{ path: ".env", category: "local", variableCount: 1, isExample: false }],
        publicPrefixedCount: 1,
        declarationDiscoveryStatus: "partial",
        evidence: [],
      },
    });

    renderScanResults(output, intelligence);

    const allOutput = output.writes.join("\n");
    expect(allOutput).toContain("Public-prefixed variables");
    expect(allOutput).toContain("Declaration discovery");
  });

  it("outputs success message at end", () => {
    const output = createMockOutput();
    const intelligence = createMockIntelligence();

    renderScanResults(output, intelligence);

    expect(output.success).toHaveBeenCalledWith("Project intelligence scan completed.");
  });
});
