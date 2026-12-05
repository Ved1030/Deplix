import type {
  FileInventory,
  ParsedFileCache,
  ScannerConfig,
  CancellationToken,
  DetectorContext,
} from "./types/index.js";
import { discoverWorkspace } from "./discovery/workspace.js";
import { populateParsedCache } from "./parsers/index.js";
import { globalDetectorRegistry, type BaseDetector } from "./detectors/registry.js";

export interface ScannerContextOptions {
  projectRoot: string;
  config: ScannerConfig;
  cancellationToken: CancellationToken;
  enabledDetectors?: readonly string[];
  disabledDetectors?: readonly string[];
}

export class ScannerContext {
  public readonly projectRoot: string;
  public readonly config: ScannerConfig;
  public readonly cancellationToken: CancellationToken;
  public readonly enabledDetectors: readonly string[];
  public readonly disabledDetectors: readonly string[];

  private _fileInventory: FileInventory | undefined;
  private _parsedFiles: ParsedFileCache | undefined;
  private initializationPromise: Promise<void> | undefined;

  constructor(options: ScannerContextOptions) {
    this.projectRoot = options.projectRoot;
    this.config = options.config;
    this.cancellationToken = options.cancellationToken;
    this.enabledDetectors = options.enabledDetectors ?? [];
    this.disabledDetectors = options.disabledDetectors ?? [];
  }

  async initialize(): Promise<void> {
    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    this.initializationPromise = this.performInitialization();
    return this.initializationPromise;
  }

  private async performInitialization(): Promise<void> {
    this.cancellationToken.throwIfCancelled();

    this._fileInventory = await discoverWorkspace({
      projectRoot: this.projectRoot,
      config: this.config,
      cancellationToken: this.cancellationToken,
    });

    this.cancellationToken.throwIfCancelled();

    this._parsedFiles = await populateParsedCache(
      this._fileInventory!,
      this.projectRoot,
      this.cancellationToken,
    );

    if (this.enabledDetectors.length > 0) {
      globalDetectorRegistry.setEnabled(this.enabledDetectors, true);
    }
    if (this.disabledDetectors.length > 0) {
      globalDetectorRegistry.setEnabled(this.disabledDetectors, false);
    }
  }

  get fileInventory(): FileInventory {
    if (!this._fileInventory) {
      throw new Error("ScannerContext not initialized. Call initialize() first.");
    }
    return this._fileInventory;
  }

  get parsedFiles(): ParsedFileCache {
    if (!this._parsedFiles) {
      throw new Error("ScannerContext not initialized. Call initialize() first.");
    }
    return this._parsedFiles;
  }

  createDetectorContext(): DetectorContext {
    if (!this._fileInventory || !this._parsedFiles) {
      throw new Error("ScannerContext not initialized. Call initialize() first.");
    }
    return {
      projectRoot: this.projectRoot,
      fileInventory: this._fileInventory,
      parsedFiles: this._parsedFiles,
      cancellationToken: this.cancellationToken,
      config: this.config,
    };
  }

  getApplicableDetectors(): readonly BaseDetector[] {
    return globalDetectorRegistry.getApplicable(this.createDetectorContext());
  }

  isInitialized(): boolean {
    return this._fileInventory !== undefined && this._parsedFiles !== undefined;
  }
}

export async function createScannerContext(
  options: ScannerContextOptions,
): Promise<ScannerContext> {
  const context = new ScannerContext(options);
  await context.initialize();
  return context;
}
