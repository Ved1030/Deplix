import type {
  ScanProgress,
  ScanMetadata,
  ProjectIntelligence,
  ScannerConfig,
  CancellationToken,
  DetectorContext,
  BaseDetector,
  DetectorResult,
  ScannerWarning,
} from "./types/index.js";
import { createScannerContext, type ScannerContext } from "./context.js";
import { globalDetectorRegistry } from "./detectors/registry.js";
import { aggregateIntelligence } from "./intelligence/aggregator.js";
import { discoverApplications } from "./discovery/applications.js";
import {
  DEFAULT_IGNORED_DIRECTORIES,
  DEFAULT_IGNORED_FILES,
  DEFAULT_MAX_TOTAL_BYTES_READ,
} from "../constants/index.js";

export const DEFAULT_SCANNER_CONFIG: Readonly<ScannerConfig> = Object.freeze({
  maxFileSize: 5 * 1024 * 1024,
  maxFiles: 10000,
  maxDirectoryDepth: 50,
  maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
  maxConcurrency: 16,
  scanTimeoutMs: 120_000,
  ignoredDirectories: DEFAULT_IGNORED_DIRECTORIES,
  ignoredFiles: DEFAULT_IGNORED_FILES,
  enableEnvironmentDiscovery: true,
  environmentDiscoveryPolicy: "safe",
});

export interface ScannerOrchestratorOptions {
  projectRoot: string;
  config?: Partial<ScannerConfig>;
  cancellationToken: CancellationToken;
  enabledDetectors: readonly string[];
  disabledDetectors: readonly string[];
  progressCallback?: (progress: ScanProgress) => void;
  /** Internal consumers can reuse the read-only inventory and parsed metadata. */
  inspectContext?: (context: DetectorContext) => void;
}

export class ScannerOrchestrator {
  private readonly options: ScannerOrchestratorOptions;
  private readonly config: ScannerConfig;
  private context: ScannerContext | undefined;
  private startTime: number = 0;
  private scanMetadata: Partial<ScanMetadata> = {};

  constructor(options: ScannerOrchestratorOptions) {
    this.options = options;
    this.config = { ...DEFAULT_SCANNER_CONFIG, ...options.config };
  }

  async scan(): Promise<ProjectIntelligence> {
    this.startTime = Date.now();
    this.scanMetadata = {
      schemaVersion: "1.0.0",
      scannedAt: new Date().toISOString(),
      projectRoot: this.options.projectRoot,
      durationMs: 0,
      filesDiscovered: 0,
      filesParsed: 0,
      filesScannedForEnv: 0,
      uniqueFilesInspected: 0,
      filesSkipped: 0,
      directoriesInspected: 0,
      detectorsExecuted: 0,
      detectorsSkipped: 0,
      detectorsTotal: 0,
      detectorFailures: 0,
      bytesRead: 0,
      completionStatus: "complete",
      partialResults: false,
    };

    this.reportProgress({
      phase: "initializing",
      filesProcessed: 0,
      totalFiles: 0,
      detectorsCompleted: 0,
      detectorsTotal: 0,
      elapsedMs: 0,
    });

    try {
      this.context = await createScannerContext({
        projectRoot: this.options.projectRoot,
        config: this.config,
        cancellationToken: this.options.cancellationToken,
        enabledDetectors: this.options.enabledDetectors,
        disabledDetectors: this.options.disabledDetectors,
      });
      this.options.inspectContext?.(this.context.createDetectorContext());

      this.reportProgress({
        phase: "discovery",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: 0,
        detectorsTotal: 0,
        elapsedMs: Date.now() - this.startTime,
      });

      this.scanMetadata.filesDiscovered = this.context.fileInventory.stats.totalFiles;
      this.scanMetadata.filesSkipped = this.context.fileInventory.stats.skippedEntries;
      this.scanMetadata.directoriesInspected = this.context.fileInventory.stats.scannedDirectories;
      this.scanMetadata.bytesRead = this.context.fileInventory.stats.totalBytes;

      this.reportProgress({
        phase: "parsing",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: 0,
        detectorsTotal: 0,
        elapsedMs: Date.now() - this.startTime,
      });

      this.reportProgress({
        phase: "discovering-applications",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: 0,
        detectorsTotal: 0,
        elapsedMs: Date.now() - this.startTime,
      });

      const appDiscovery = await discoverApplications(
        this.options.projectRoot,
        this.context.fileInventory,
        this.context.parsedFiles,
      );

      this.reportProgress({
        phase: "detecting",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: 0,
        detectorsTotal: 0,
        elapsedMs: Date.now() - this.startTime,
      });

      const detectorContext = this.context.createDetectorContext();
      const applicableDetectors = globalDetectorRegistry.getApplicable(detectorContext);

      this.scanMetadata.detectorsTotal = applicableDetectors.length;

      this.reportProgress({
        phase: "detecting",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: 0,
        detectorsTotal: applicableDetectors.length,
        elapsedMs: Date.now() - this.startTime,
      });

      // Track files scanned for environment variables
      const envDetector = applicableDetectors.find((d) => d.identity.id === "environment-detector");
      let filesScannedForEnv = 0;
      if (envDetector) {
        // Count source files that would be scanned for env vars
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
        filesScannedForEnv = this.context.fileInventory.entries.filter(
          (e) => !e.isDirectory && sourceExtensions.includes(e.extension) && e.size <= 1024 * 1024,
        ).length;
      }
      this.scanMetadata.filesScannedForEnv = filesScannedForEnv;

      // Calculate unique files inspected (parsed files + source files scanned for env)
      const parsedFilePaths = new Set<string>();
      for (const map of [
        this.context.parsedFiles.json,
        this.context.parsedFiles.yaml,
        this.context.parsedFiles.toml,
        this.context.parsedFiles.env,
        this.context.parsedFiles.dockerfile,
        this.context.parsedFiles.compose,
      ]) {
        for (const key of map.keys()) {
          parsedFilePaths.add(key);
        }
      }
      this.scanMetadata.filesParsed = parsedFilePaths.size;
      // Add source files scanned for env (approximate - would need actual detector to get exact)
      const sourceFilesForEnv = new Set<string>();
      if (envDetector) {
        for (const entry of this.context.fileInventory.entries) {
          if (
            !entry.isDirectory &&
            [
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
            ].includes(entry.extension) &&
            entry.size <= 1024 * 1024
          ) {
            sourceFilesForEnv.add(entry.relativePath);
          }
        }
      }
      const allInspectedFiles = new Set([...parsedFilePaths, ...sourceFilesForEnv]);
      this.scanMetadata.uniqueFilesInspected = allInspectedFiles.size;

      const detectorResults = new Map<string, DetectorResult<unknown>>();
      const allWarnings: ScannerWarning[] = [];
      let detectorsExecuted = 0;
      const detectorsSkipped = 0;
      let detectorFailures = 0;

      for (const detector of applicableDetectors) {
        this.options.cancellationToken.throwIfCancelled();

        this.reportProgress({
          phase: "detecting",
          currentDetector: detector.identity.name,
          filesProcessed: this.context.fileInventory.stats.totalFiles,
          totalFiles: this.context.fileInventory.stats.totalFiles,
          detectorsCompleted: detectorsExecuted,
          detectorsTotal: applicableDetectors.length,
          elapsedMs: Date.now() - this.startTime,
        });

        try {
          const result = await this.executeDetectorWithTimeout(detector, detectorContext);
          detectorResults.set(detector.identity.id, result);
          allWarnings.push(...result.warnings);
          detectorsExecuted++;
          this.scanMetadata.detectorsExecuted = detectorsExecuted;
        } catch (error) {
          detectorFailures++;
          this.scanMetadata.detectorFailures = detectorFailures;
          allWarnings.push({
            code: "DETECTOR_ERROR",
            message: `Detector ${detector.identity.name} failed: ${error instanceof Error ? error.message : String(error)}`,
            detectorId: detector.identity.id,
          });
        }
      }

      this.reportProgress({
        phase: "aggregating",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: detectorsExecuted,
        detectorsTotal: applicableDetectors.length,
        elapsedMs: Date.now() - this.startTime,
      });

      this.scanMetadata.detectorsSkipped = detectorsSkipped;
      this.scanMetadata.durationMs = Date.now() - this.startTime;

      const intelligence = aggregateIntelligence(
        this.context.fileInventory,
        this.context.parsedFiles,
        detectorResults,
        allWarnings,
        this.scanMetadata as ScanMetadata,
        this.options.projectRoot,
        appDiscovery.applications,
      );

      this.reportProgress({
        phase: "completed",
        filesProcessed: this.context.fileInventory.stats.totalFiles,
        totalFiles: this.context.fileInventory.stats.totalFiles,
        detectorsCompleted: detectorsExecuted,
        detectorsTotal: applicableDetectors.length,
        elapsedMs: Date.now() - this.startTime,
      });

      return intelligence;
    } catch (error) {
      this.scanMetadata.durationMs = Date.now() - this.startTime;
      this.scanMetadata.completionStatus = "failed";
      this.scanMetadata.partialResults = true;

      const meta = this.scanMetadata as ScanMetadata;
      this.reportProgress({
        phase: "failed",
        filesProcessed: meta.filesDiscovered,
        totalFiles: meta.filesDiscovered,
        detectorsCompleted: meta.detectorsExecuted,
        detectorsTotal: meta.detectorsTotal,
        elapsedMs: Date.now() - this.startTime,
      });

      throw error;
    }
  }

  private async executeDetectorWithTimeout(
    detector: BaseDetector,
    context: DetectorContext,
  ): Promise<DetectorResult<unknown>> {
    const timeoutMs = this.config.scanTimeoutMs;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const result = await Promise.race([
        detector.detect(context),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener("abort", () => {
            reject(new Error(`Detector ${detector.identity.id} timed out after ${timeoutMs}ms`));
          });
        }),
      ]);
      return result;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private reportProgress(progress: ScanProgress): void {
    if (this.options.progressCallback) {
      this.options.progressCallback(progress);
    }
  }
}

export async function scanProject(
  options: ScannerOrchestratorOptions,
): Promise<ProjectIntelligence> {
  const orchestrator = new ScannerOrchestrator(options);
  return orchestrator.scan();
}
