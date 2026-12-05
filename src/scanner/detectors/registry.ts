import type {
  DetectorIdentity,
  DetectorCategory,
  DetectorApplicability,
  DetectorContext,
  DetectorResult,
  DetectorError,
  ScannerWarning,
  Evidence,
  Confidence,
  FileLocation,
} from "../types/index.js";

export interface BaseDetector<T = unknown> {
  readonly identity: DetectorIdentity;
  readonly applicability: DetectorApplicability;
  readonly requiredFiles: readonly string[];
  readonly requiredPaths: readonly string[];
  readonly requiredExtensions: readonly string[];
  readonly requiredDependencies: readonly string[];
  readonly requiredManifests: readonly string[];

  isApplicable(context: DetectorContext): boolean;
  detect(context: DetectorContext): Promise<DetectorResult<T>>;
}

export abstract class AbstractDetector<T = unknown> implements BaseDetector<T> {
  public abstract readonly identity: DetectorIdentity;
  public abstract readonly applicability: DetectorApplicability;

  public get requiredFiles(): readonly string[] {
    return this.applicability.requiredFiles ?? [];
  }

  public get requiredPaths(): readonly string[] {
    return this.applicability.requiredPaths ?? [];
  }

  public get requiredExtensions(): readonly string[] {
    return this.applicability.requiredExtensions ?? [];
  }

  public get requiredDependencies(): readonly string[] {
    return this.applicability.requiredDependencies ?? [];
  }

  public get requiredManifests(): readonly string[] {
    return this.applicability.requiredManifests ?? [];
  }

  public isApplicable(context: DetectorContext): boolean {
    if (!this.checkRequiredFiles(context)) return false;
    if (!this.checkRequiredPaths(context)) return false;
    if (!this.checkRequiredExtensions(context)) return false;
    if (!this.checkRequiredDependencies(context)) return false;
    if (!this.checkRequiredManifests(context)) return false;
    return this.customApplicabilityCheck(context);
  }

  protected checkRequiredFiles(context: DetectorContext): boolean {
    if (this.requiredFiles.length === 0) return true;
    return this.requiredFiles.some((file) =>
      context.fileInventory.entries.some(
        (entry) => !entry.isDirectory && entry.relativePath === file,
      ),
    );
  }

  protected checkRequiredPaths(context: DetectorContext): boolean {
    if (this.requiredPaths.length === 0) return true;
    return this.requiredPaths.some((requiredPath) =>
      context.fileInventory.entries.some((entry) => entry.relativePath.startsWith(requiredPath)),
    );
  }

  protected checkRequiredExtensions(context: DetectorContext): boolean {
    if (this.requiredExtensions.length === 0) return true;
    return this.requiredExtensions.some((ext) =>
      context.fileInventory.filesByExtension.has(ext.toLowerCase()),
    );
  }

  protected checkRequiredDependencies(context: DetectorContext): boolean {
    if (this.requiredDependencies.length === 0) return true;
    const packageJson = context.parsedFiles.json.get("package.json");
    if (!packageJson || typeof packageJson !== "object" || packageJson === null) {
      return false;
    }
    const pkg = packageJson as Record<string, unknown>;
    const allDeps = [
      ...Object.keys((pkg["dependencies"] as Record<string, string>) ?? {}),
      ...Object.keys((pkg["devDependencies"] as Record<string, string>) ?? {}),
      ...Object.keys((pkg["peerDependencies"] as Record<string, string>) ?? {}),
      ...Object.keys((pkg["optionalDependencies"] as Record<string, string>) ?? {}),
    ];
    return this.requiredDependencies.some((dep) => allDeps.includes(dep));
  }

  protected checkRequiredManifests(context: DetectorContext): boolean {
    if (this.requiredManifests.length === 0) return true;
    return this.requiredManifests.some((manifest) =>
      context.fileInventory.entries.some(
        (entry) => !entry.isDirectory && entry.relativePath === manifest,
      ),
    );
  }

  protected customApplicabilityCheck(_context: DetectorContext): boolean {
    return true;
  }

  public abstract detect(context: DetectorContext): Promise<DetectorResult<T>>;

  protected createEvidence(
    type: Evidence["type"],
    source: string,
    detail: string,
    detectorId: string,
    location?: { relativePath: string; line?: number; column?: number },
  ): Evidence {
    const evidence: Evidence = {
      type,
      source,
      detail,
      detectorId,
    };
    if (location !== undefined) {
      const loc: FileLocation = { relativePath: location.relativePath };
      if (location.line !== undefined) loc.line = location.line;
      if (location.column !== undefined) loc.column = location.column;
      evidence.location = loc;
    }
    return evidence;
  }

  protected createResult(
    detections: readonly T[],
    warnings: readonly ScannerWarning[] = [],
    errors: readonly DetectorError[] = [],
    executionTimeMs: number,
  ): DetectorResult<T> {
    return {
      detectorId: this.identity.id,
      detections: Object.freeze([...detections]),
      warnings: Object.freeze([...warnings]),
      errors: Object.freeze([...errors]),
      executionTimeMs,
    };
  }

  protected createWarning(code: string, message: string, filePath?: string): ScannerWarning {
    return {
      code,
      message,
      detectorId: this.identity.id,
      filePath: filePath ?? "",
    };
  }

  protected createError(
    code: string,
    message: string,
    filePath?: string,
    cause?: unknown,
  ): DetectorError {
    return {
      code,
      message,
      filePath: filePath ?? "",
      cause,
      detectorId: this.identity.id,
    };
  }

  protected createConfidence(value: number): Confidence {
    if (value < 0 || value > 1 || !Number.isFinite(value)) {
      throw new RangeError("Confidence must be a finite number between 0 and 1");
    }
    return value as Confidence;
  }
}

export interface DetectorRegistration<T = unknown> {
  detector: BaseDetector<T>;
  priority: number;
  enabled: boolean;
}

export class DetectorRegistry {
  private detectors = new Map<string, DetectorRegistration>();
  private detectorsByCategory = new Map<DetectorCategory, Set<string>>();

  register<T>(detector: BaseDetector<T>, priority = 0): void {
    const id = detector.identity.id;
    if (this.detectors.has(id)) {
      throw new Error(`Detector with id "${id}" is already registered`);
    }

    const registration: DetectorRegistration<T> = {
      detector,
      priority,
      enabled: true,
    };

    this.detectors.set(id, registration);

    const category = detector.identity.category;
    if (!this.detectorsByCategory.has(category)) {
      this.detectorsByCategory.set(category, new Set());
    }
    this.detectorsByCategory.get(category)!.add(id);
  }

  unregister(id: string): boolean {
    const registration = this.detectors.get(id);
    if (!registration) return false;

    this.detectors.delete(id);
    this.detectorsByCategory.get(registration.detector.identity.category)?.delete(id);
    return true;
  }

  get(id: string): BaseDetector | undefined {
    return this.detectors.get(id)?.detector;
  }

  getAll(): readonly BaseDetector[] {
    return Array.from(this.detectors.values())
      .filter((r) => r.enabled)
      .sort((a, b) => b.priority - a.priority)
      .map((r) => r.detector);
  }

  getByCategory(category: DetectorCategory): readonly BaseDetector[] {
    const ids = this.detectorsByCategory.get(category) ?? new Set();
    const detectors: BaseDetector[] = [];
    for (const id of ids) {
      const reg = this.detectors.get(id);
      if (reg && reg.enabled) {
        detectors.push(reg.detector);
      }
    }
    return detectors;
  }

  getApplicable(context: DetectorContext): readonly BaseDetector[] {
    return this.getAll().filter((detector) => detector.isApplicable(context));
  }

  enable(id: string): boolean {
    const registration = this.detectors.get(id);
    if (!registration) return false;
    registration.enabled = true;
    return true;
  }

  disable(id: string): boolean {
    const registration = this.detectors.get(id);
    if (!registration) return false;
    registration.enabled = false;
    return true;
  }

  setEnabled(ids: readonly string[], enabled: boolean): void {
    for (const id of ids) {
      const registration = this.detectors.get(id);
      if (registration) {
        registration.enabled = enabled;
      }
    }
  }

  isEnabled(id: string): boolean {
    return this.detectors.get(id)?.enabled ?? false;
  }

  getRegisteredIds(): readonly string[] {
    return Array.from(this.detectors.keys());
  }

  clear(): void {
    this.detectors.clear();
    this.detectorsByCategory.clear();
  }
}

export const globalDetectorRegistry = new DetectorRegistry();
