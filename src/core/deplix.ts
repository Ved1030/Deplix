import { loadConfig } from "../config/index.js";
import { PRODUCT_NAME, VERSION } from "../constants/index.js";
import { DeplixError, FeatureNotImplementedError } from "../errors/index.js";
import { Logger } from "../logging/index.js";
import type {
  DeplixConfig,
  DeplixOptions,
  LoggingConfig,
  PartialDeepConfig,
  ProjectInfo,
  RepairOptions,
  ScanOptions,
} from "../types/index.js";
import { validateProjectDirectory } from "../utils/paths.js";
import { readProjectInfo } from "./project.js";
import {
  diagnoseWorkspace,
  type DiagnosticOptions,
  type DiagnosticReport,
} from "../diagnostics/index.js";

/**
 * Foundational public SDK entry point.
 *
 * The constructor only stores options; all filesystem work happens in
 * {@link Deplix.initialize}. Initialization validates the project path, loads
 * and validates configuration, creates a logger and reads minimal project
 * metadata. It does not scan the repository, execute commands, modify files or
 * contact external services.
 */
export class Deplix {
  private readonly options: DeplixOptions;
  private configuration: DeplixConfig | undefined;
  private projectInfoValue: ProjectInfo | undefined;
  private loggerInstance: Logger;
  private initialization: Promise<this> | undefined;

  constructor(options: DeplixOptions = {}) {
    this.options = { ...options };
    this.loggerInstance = new Logger({ level: "silent" });
  }

  /** Product version taken from the single package source of truth. */
  get version(): string {
    return VERSION;
  }

  /** Whether {@link Deplix.initialize} has completed successfully. */
  get isInitialized(): boolean {
    return this.configuration !== undefined;
  }

  /** Validated configuration. Throws if the instance is not initialized. */
  get config(): DeplixConfig {
    return this.requireConfig();
  }

  /** Logger for the current instance. Silent until initialization configures it. */
  get logger(): Logger {
    return this.loggerInstance;
  }

  /** Safe project metadata. Throws if the instance is not initialized. */
  get projectInfo(): ProjectInfo {
    if (this.projectInfoValue === undefined) {
      throw this.notInitializedError();
    }
    return this.projectInfoValue;
  }

  /**
   * Initializes the SDK. Call once before using configuration or metadata.
   *
   * Repeated calls are idempotent: after a successful initialization the same
   * instance is returned without repeating work. Concurrent calls share the
   * in-flight initialization. A failed initialization can be retried.
   */
  async initialize(): Promise<this> {
    if (this.configuration !== undefined) return this;

    if (this.initialization === undefined) {
      this.initialization = this.performInitialization();
    }

    try {
      return await this.initialization;
    } finally {
      this.initialization = undefined;
    }
  }

  /**
   * Placeholder for the future deployment scanner. Always rejects with
   * `NOT_IMPLEMENTED` until the scanning engine is implemented.
   */
  async scan(_options?: ScanOptions): Promise<never> {
    throw new FeatureNotImplementedError(
      "Deployment scanning is not implemented yet. It will be added in a later phase.",
    );
  }

  /** Runs read-only deployment diagnostics against the selected workspace. */
  async diagnose(options: DiagnosticOptions = {}): Promise<DiagnosticReport> {
    const workspace = await validateProjectDirectory(
      options.workspace ?? this.options.projectPath ?? process.cwd(),
    );
    const overrides = this.buildOverrides();
    const config = await loadConfig({
      projectPath: workspace,
      ...(overrides ? { overrides } : {}),
    });
    return diagnoseWorkspace(config, { ...options, workspace });
  }

  /**
   * Placeholder for the future fix engine. Always rejects with `NOT_IMPLEMENTED`
   * until fixes are implemented.
   */
  async fix(_options?: RepairOptions): Promise<never> {
    throw new FeatureNotImplementedError(
      "The fix engine is not implemented yet. It will be added in a later phase.",
    );
  }

  /**
   * Backwards-compatible alias for {@link Deplix.fix}.
   *
   * @deprecated Use {@link Deplix.fix}. This alias is kept only for callers of
   * the Phase 1 preview API and may be removed before the stable release.
   */
  async repair(options?: RepairOptions): Promise<never> {
    return this.fix(options);
  }

  private async performInitialization(): Promise<this> {
    const projectPath = await validateProjectDirectory(this.options.projectPath ?? process.cwd());
    const overrides = this.buildOverrides();
    const config = await loadConfig(
      overrides === undefined ? { projectPath } : { projectPath, overrides },
    );
    const logger = new Logger({ level: config.logging.level, color: config.logging.color });
    const projectInfo = await readProjectInfo(projectPath);

    this.configuration = config;
    this.loggerInstance = logger;
    this.projectInfoValue = projectInfo;

    logger.debug(`Initialized ${PRODUCT_NAME} ${VERSION} for ${projectPath}`);
    return this;
  }

  private buildOverrides(): PartialDeepConfig | undefined {
    if (this.options.config === undefined && this.options.logging === undefined) {
      return undefined;
    }

    const overrides: PartialDeepConfig = { ...(this.options.config ?? {}) };
    if (this.options.logging !== undefined) {
      const logging: Partial<LoggingConfig> = {
        ...(overrides.logging ?? {}),
        ...this.options.logging,
      };
      overrides.logging = logging;
    }
    return overrides;
  }

  private requireConfig(): DeplixConfig {
    if (this.configuration === undefined) {
      throw this.notInitializedError();
    }
    return this.configuration;
  }

  private notInitializedError(): DeplixError {
    return new DeplixError("Deplix has not been initialized. Call initialize() first.", {
      code: "NOT_INITIALIZED",
    });
  }
}
