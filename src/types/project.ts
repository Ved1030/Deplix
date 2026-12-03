/** Detected project architecture. */
export interface ProjectArchitecture {
  /** Whether a frontend application was detected. */
  frontend: boolean;
  /** Whether a backend application was detected. */
  backend: boolean;
  /** Whether a database configuration was detected. */
  database: boolean;
  /** Whether container configuration was detected. */
  container: boolean;
  /** Raw list of detected technology hints. */
  hints: string[];
}

/** Framework information detected for a project. */
export interface FrameworkInfo {
  /** Framework name, e.g. "react", "next", "express". */
  name: string;
  /** Detected version, when available. */
  version?: string;
  /** Confidence of the detection (0..1). */
  confidence: number;
}

/** Safe, non-sensitive metadata about a project. */
export interface ProjectInfo {
  /** Absolute, normalized project root. */
  projectPath: string;
  /** Project name from package.json, when present. */
  name?: string;
  /** Project version from package.json, when present. */
  version?: string;
  /** Detected architecture summary. */
  architecture: ProjectArchitecture;
  /** Detected frameworks. */
  frameworks: FrameworkInfo[];
  /** Whether a package.json was found. */
  hasPackageJson: boolean;
}
