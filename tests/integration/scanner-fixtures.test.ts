import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { scanProject } from "../../src/scanner/index.js";
import { CancellationToken } from "../../src/cli/utils/cancellation.js";
import { rm, mkdir } from "node:fs/promises";
import { join } from "node:path";

const FIXTURES_DIR = join(__dirname, "..", "fixtures", "scanner");

describe("Scanner Integration Tests", () => {
  const cancellationToken = new CancellationToken();

  beforeAll(async () => {
    // Ensure fixtures directory exists
  });

  afterAll(async () => {
    cancellationToken.cancel();
  });

  describe("Node.js Application", () => {
    it("detects Node.js application with Express and dependencies", async () => {
      const projectRoot = join(FIXTURES_DIR, "node-app");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.project.name).toBe("test-node-app");
      expect(intelligence.applications.length).toBeGreaterThanOrEqual(1);
      const app = intelligence.applications[0];
      expect(app).toBeDefined();
      if (app) {
        expect(app.name).toBe("test-node-app");
        expect(app.type).toBe("backend"); // Express app detected as backend
      }

      // Check languages
      const languages = intelligence.languages.map((l) => l.language);
      expect(languages).toContain("javascript");

      // Check frameworks
      const frameworks = intelligence.frameworks.map((f) => f.framework);
      expect(frameworks).toContain("express");

      // Check dependencies
      const depNames = intelligence.dependencies.map((d) => d.name);
      expect(intelligence.dependencies).toEqual(intelligence.applications[0]?.dependencies);
      expect(depNames).toContain("express");
      expect(depNames).toContain("lodash");

      // Check runtime
      const runtimes = intelligence.runtimes.map((r) => r.runtime);
      expect(runtimes).toContain("node");

      // Check package manager
      const packageManagers = intelligence.packageManagers.map((pm) => pm.name);
      expect(packageManagers).toContain("npm");

      // Check scan metadata
      expect(intelligence.scan.filesDiscovered).toBeGreaterThan(0);
      expect(intelligence.scan.filesParsed).toBeGreaterThanOrEqual(0);
      expect(intelligence.scan.uniqueFilesInspected).toBeGreaterThan(0);
    });
  });

  describe("CLI Application with Commander", () => {
    it("detects CLI application with Commander and @clack/prompts", async () => {
      const projectRoot = join(FIXTURES_DIR, "cli-app");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.project.name).toBe("test-cli-app");
      expect(intelligence.applications.length).toBeGreaterThanOrEqual(1);

      // Check frameworks
      const frameworks = intelligence.frameworks.map((f) => f.framework);
      expect(frameworks).toContain("commander");

      // Check dependencies
      const depNames = intelligence.dependencies.map((d) => d.name);
      expect(depNames).toContain("commander");
      expect(depNames).toContain("chalk");
    });
  });

  describe("Nested Frontend/Backend Repository", () => {
    it("discovers separate frontend and backend applications", async () => {
      const projectRoot = join(FIXTURES_DIR, "nested-frontend-backend");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      // Should discover both frontend and backend as separate applications
      expect(intelligence.applications.length).toBeGreaterThanOrEqual(2);

      const appNames = intelligence.applications.map((a) => a.name);
      expect(appNames).toContain("test-frontend");
      expect(appNames).toContain("test-backend");

      // Check frontend framework detection
      const frontendApp = intelligence.applications.find((a) => a.name === "test-frontend");
      expect(frontendApp).toBeDefined();
      const frontendFrameworks = frontendApp!.frameworks.map((f) => f.framework);
      expect(frontendFrameworks).toContain("nextjs");
      expect(frontendFrameworks).toContain("react");
      const nextDependency = expect.objectContaining({
        name: "next",
        declaredVersion: "^14.0.0",
        manifestPath: "frontend/package.json",
        owningApplication: frontendApp?.id,
      });
      expect(frontendApp?.dependencies).toContainEqual(nextDependency);
      expect(intelligence.dependencies.filter((dependency) => dependency.name === "next")).toEqual([
        nextDependency,
      ]);

      // Check backend framework detection
      const backendApp = intelligence.applications.find((a) => a.name === "test-backend");
      expect(backendApp).toBeDefined();
      const backendFrameworks = backendApp!.frameworks.map((f) => f.framework);
      expect(backendFrameworks).toContain("express");
      const expressDependency = expect.objectContaining({
        name: "express",
        manifestPath: "backend/package.json",
        owningApplication: backendApp?.id,
      });
      expect(backendApp?.dependencies).toContainEqual(expressDependency);
      expect(
        intelligence.dependencies.filter((dependency) => dependency.name === "express"),
      ).toEqual([expressDependency]);
    });
  });

  describe("npm Workspace Monorepo", () => {
    it("detects npm workspace with multiple packages", async () => {
      const projectRoot = join(FIXTURES_DIR, "npm-monorepo");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.project.name).toBe("test-npm-monorepo");
      expect(intelligence.applications.length).toBeGreaterThanOrEqual(1);
      const packageA = intelligence.applications.find(
        (candidate) => candidate.name === "@test/pkg-a",
      );
      expect(packageA?.relativePath).toBe("packages/pkg-a");
      expect(packageA?.dependencies).toContainEqual(
        expect.objectContaining({ name: "zod", manifestPath: "packages/pkg-a/package.json" }),
      );

      // Should detect workspace
      const app = intelligence.applications.find(
        (a) => a.name === "test-npm-monorepo" || a.name === "@test/pkg-a",
      );
      expect(app).toBeDefined();

      // Check package manager
      const packageManagers = intelligence.packageManagers.map((pm) => pm.name);
      expect(packageManagers).toContain("npm");

      // Check root dependencies (typescript is in root devDependencies)
      const depNames = intelligence.dependencies.map((d) => d.name);
      expect(depNames).toContain("typescript");
    });
  });

  describe("pnpm Workspace Monorepo", () => {
    it("detects pnpm workspace with multiple packages", async () => {
      const projectRoot = join(FIXTURES_DIR, "pnpm-monorepo");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.project.name).toBe("test-pnpm-monorepo");
      expect(intelligence.applications.length).toBeGreaterThanOrEqual(1);

      // Check package manager (detected via pnpm-workspace.yaml)
      const packageManagers = intelligence.packageManagers.map((pm) => pm.name);
      expect(packageManagers).toContain("pnpm");

      // Check root dependencies (typescript is in root devDependencies)
      const depNames = intelligence.dependencies.map((d) => d.name);
      expect(depNames).toContain("typescript");
    });
  });

  describe("Docker Compose Deployment", () => {
    it("detects Docker Compose with multiple services and environments", async () => {
      const projectRoot = join(FIXTURES_DIR, "docker-compose-app");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      // Check containers
      expect(intelligence.containers.length).toBeGreaterThan(0);
      const totalComposeFiles = intelligence.containers.reduce(
        (sum, c) => sum + c.composeFiles.length,
        0,
      );
      expect(totalComposeFiles).toBeGreaterThanOrEqual(2); // compose.yaml and compose.staging.yaml

      // Check services in compose files
      const allServices = intelligence.containers.flatMap((c) =>
        c.composeFiles.flatMap((cf) => cf.services.map((s) => s.name)),
      );
      expect(allServices).toContain("frontend");
      expect(allServices).toContain("backend");
      expect(allServices).toContain("db");
      expect(allServices).toContain("redis");
      expect(allServices).toContain("nginx");

      // Check networks
      const networks = intelligence.containers.flatMap((c) =>
        c.composeFiles.flatMap((cf) => cf.networks.map((n) => n.name)),
      );
      expect(networks).toContain("app-network");

      // Check volumes
      const volumes = intelligence.containers.flatMap((c) =>
        c.composeFiles.flatMap((cf) => cf.volumes.map((v) => v.name)),
      );
      expect(volumes).toContain("postgres_data");
      expect(volumes).toContain("redis_data");

      // Check nginx detection in infrastructure
      const infrastructure = intelligence.infrastructure.map((i) => i.technology);
      expect(infrastructure).toContain("nginx");

      // Note: Database detection from compose services is not yet implemented
    });
  });

  describe("Empty Workspace", () => {
    it("handles empty workspace gracefully", async () => {
      const emptyDir = join(FIXTURES_DIR, "empty-workspace");
      await mkdir(emptyDir, { recursive: true });

      try {
        const intelligence = await scanProject({
          projectRoot: emptyDir,
          cancellationToken,
          enabledDetectors: [],
          disabledDetectors: [],
          config: {
            maxFileSize: 5 * 1024 * 1024,
            maxFiles: 10000,
            maxDirectoryDepth: 50,
            maxTotalBytesRead: 50 * 1024 * 1024,
            maxConcurrency: 16,
            scanTimeoutMs: 60_000,
            ignoredDirectories: ["node_modules", ".git", "dist", "build"],
            ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
            enableEnvironmentDiscovery: true,
            environmentDiscoveryPolicy: "safe",
          },
        });

        expect(intelligence.applications.length).toBe(0);
        expect(intelligence.scan.filesDiscovered).toBe(0);
        expect(intelligence.scan.filesParsed).toBe(0);
        expect(intelligence.scan.uniqueFilesInspected).toBe(0);
      } finally {
        await rm(emptyDir, { recursive: true, force: true });
      }
    });
  });

  describe("Invalid Workspace", () => {
    it("throws error for non-existent workspace", async () => {
      const nonExistentPath = join(FIXTURES_DIR, "non-existent-workspace-12345");

      await expect(
        scanProject({
          projectRoot: nonExistentPath,
          cancellationToken,
          enabledDetectors: [],
          disabledDetectors: [],
          config: {
            maxFileSize: 5 * 1024 * 1024,
            maxFiles: 10000,
            maxDirectoryDepth: 50,
            maxTotalBytesRead: 50 * 1024 * 1024,
            maxConcurrency: 16,
            scanTimeoutMs: 60_000,
            ignoredDirectories: ["node_modules", ".git", "dist", "build"],
            ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
            enableEnvironmentDiscovery: true,
            environmentDiscoveryPolicy: "safe",
          },
        }),
      ).rejects.toThrow("Workspace does not exist");
    });

    it("throws error for file path instead of directory", async () => {
      const filePath = join(FIXTURES_DIR, "node-app", "package.json");

      await expect(
        scanProject({
          projectRoot: filePath,
          cancellationToken,
          enabledDetectors: [],
          disabledDetectors: [],
          config: {
            maxFileSize: 5 * 1024 * 1024,
            maxFiles: 10000,
            maxDirectoryDepth: 50,
            maxTotalBytesRead: 50 * 1024 * 1024,
            maxConcurrency: 16,
            scanTimeoutMs: 60_000,
            ignoredDirectories: ["node_modules", ".git", "dist", "build"],
            ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
            enableEnvironmentDiscovery: true,
            environmentDiscoveryPolicy: "safe",
          },
        }),
      ).rejects.toThrow("Workspace path is not a directory");
    });
  });

  describe("JSON Output", () => {
    it("produces valid JSON that can be parsed", async () => {
      const projectRoot = join(FIXTURES_DIR, "node-app");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      // Verify JSON serialization
      const jsonString = JSON.stringify(intelligence);
      expect(jsonString).toBeDefined();
      expect(jsonString.length).toBeGreaterThan(0);

      // Verify it can be parsed back
      const parsed = JSON.parse(jsonString);
      expect(parsed.schemaVersion).toBe("1.0.0");
      expect(parsed.project.name).toBe("test-node-app");
    });
  });

  describe("Repeated Scans", () => {
    it("produces consistent results across repeated scans", async () => {
      const projectRoot = join(FIXTURES_DIR, "node-app");

      const results = [];
      for (let i = 0; i < 3; i++) {
        const intelligence = await scanProject({
          projectRoot,
          cancellationToken,
          enabledDetectors: [],
          disabledDetectors: [],
          config: {
            maxFileSize: 5 * 1024 * 1024,
            maxFiles: 10000,
            maxDirectoryDepth: 50,
            maxTotalBytesRead: 50 * 1024 * 1024,
            maxConcurrency: 16,
            scanTimeoutMs: 60_000,
            ignoredDirectories: ["node_modules", ".git", "dist", "build"],
            ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
            enableEnvironmentDiscovery: true,
            environmentDiscoveryPolicy: "safe",
          },
        });
        results.push(intelligence);
      }

      // All scans should have same project name and application count
      expect(results.length).toBe(3);
      expect(results[0]!.project.name!).toBe(results[1]!.project.name!);
      expect(results[1]!.project.name!).toBe(results[2]!.project.name!);
      expect(results[0]!.applications.length).toBe(results[1]!.applications.length);
      expect(results[1]!.applications.length).toBe(results[2]!.applications.length);

      // Application IDs should be stable
      const app0_0 = results[0]!.applications[0];
      const app1_0 = results[1]!.applications[0];
      const app2_0 = results[2]!.applications[0];
      expect(app0_0).toBeDefined();
      expect(app1_0).toBeDefined();
      expect(app2_0).toBeDefined();
      if (app0_0 && app1_0 && app2_0) {
        expect(app0_0.id).toBe(app1_0.id);
        expect(app1_0.id).toBe(app2_0.id);
      }
    });
  });

  describe("Environment Variables", () => {
    it("detects environment variable references in source code", async () => {
      const projectRoot = join(FIXTURES_DIR, "node-app");
      const intelligence = await scanProject({
        projectRoot,
        cancellationToken,
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: 50 * 1024 * 1024,
          maxConcurrency: 16,
          scanTimeoutMs: 60_000,
          ignoredDirectories: ["node_modules", ".git", "dist", "build"],
          ignoredFiles: ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      // The test fixture uses process.env.PORT
      const referencedVars = intelligence.environment.referencedVariables.map((v) => v.name);
      expect(referencedVars).toContain("PORT");
    });
  });
});
