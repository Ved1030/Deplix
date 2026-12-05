import { describe, expect, it } from "vitest";
import { scanProject, discoverWorkspace, populateParsedCache, aggregateContainers, ScannerOrchestrator } from "../../src/scanner/index.js";
import { CancellationToken } from "../../src/cli/utils/cancellation.js";
import { join } from "node:path";

const FIXTURES_DIR = join(__dirname, "..", "fixtures", "scanner");

describe("Debug Docker Compose", () => {
  const cancellationToken = new CancellationToken();

  it("shows discovered files", async () => {
    const projectRoot = join(FIXTURES_DIR, "docker-compose-app");
    
    // Test discoverWorkspace directly
    const inventory = await discoverWorkspace({
      projectRoot,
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
      cancellationToken,
    });
    
    console.log("Inventory entries:", inventory.entries.length);
    const yamlFiles = inventory.entries.filter(e => !e.isDirectory && e.relativePath.endsWith(".yaml"));
    console.log("YAML files:", yamlFiles.map(f => f.relativePath));
    
    // Test populateParsedCache directly
    const parsedFiles = await populateParsedCache(inventory, projectRoot, cancellationToken);
    console.log("Parsed compose files:", parsedFiles.compose.size);
    parsedFiles.compose.forEach((_v, k) => console.log(" - Compose:", k));
    
    // Test aggregateContainers directly
    const containers = aggregateContainers(inventory, parsedFiles);
    console.log("Containers:", containers.length);
    containers.forEach((c, i) => {
      console.log(`Container ${i}: dockerfiles=${c.dockerfiles.length}, composeFiles=${c.composeFiles.length}`);
      c.composeFiles.forEach(cf => console.log(`  - Compose: ${cf.path}`));
    });
    
    // Test ScannerOrchestrator directly
    const orchestrator = new ScannerOrchestrator({
      projectRoot,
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
      cancellationToken,
      enabledDetectors: [],
      disabledDetectors: [],
    });
    
    const orchestratorIntelligence = await orchestrator.scan();
    console.log("Orchestrator containers:", orchestratorIntelligence.containers.length);
    orchestratorIntelligence.containers.forEach((c, i) => {
      console.log(`Orchestrator Container ${i}: dockerfiles=${c.dockerfiles.length}, composeFiles=${c.composeFiles.length}`);
      c.composeFiles.forEach(cf => console.log(`  - Compose: ${cf.path}`));
    });
    
    // Test ScannerOrchestrator directly
    const orchestrator1 = new ScannerOrchestrator({
      projectRoot,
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
      cancellationToken,
      enabledDetectors: [],
      disabledDetectors: [],
    });
    
    const orchestratorIntelligence1 = await orchestrator1.scan();
    console.log("Orchestrator containers:", orchestratorIntelligence1.containers.length);
    orchestratorIntelligence1.containers.forEach((c, i) => {
      console.log(`Orchestrator Container ${i}: dockerfiles=${c.dockerfiles.length}, composeFiles=${c.composeFiles.length}`);
      c.composeFiles.forEach(cf => console.log(`  - Compose: ${cf.path}`));
    });
    
    // Test scanProject with explicit options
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

    // Check what files are discovered
    console.log("ScanProject containers:", intelligence.containers.length);
    intelligence.containers.forEach((c, i) => {
      console.log(`ScanProject Container ${i}: dockerfiles=${c.dockerfiles.length}, composeFiles=${c.composeFiles.length}`);
      c.composeFiles.forEach(cf => console.log(`  - Compose: ${cf.path}`));
    });
    
    expect(intelligence.scan.filesDiscovered).toBeGreaterThan(0);
    expect(intelligence.containers.length).toBeGreaterThanOrEqual(2);
    
    // Check compose files - total across all containers
    const totalComposeFiles = intelligence.containers.reduce((sum, c) => sum + c.composeFiles.length, 0);
    expect(totalComposeFiles).toBeGreaterThanOrEqual(2);
    
    // Check deployments
    expect(intelligence.deployments.length).toBeGreaterThan(0);
    const firstDeployment = intelligence.deployments[0];
    expect(firstDeployment).toBeDefined();
    if (firstDeployment) {
      expect(firstDeployment.configurationFiles.length).toBeGreaterThanOrEqual(2);
    }
  });
});