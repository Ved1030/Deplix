import { lstat, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_IGNORED_DIRECTORIES, DEFAULT_IGNORED_FILES } from "../constants/index.js";
import {
  InvalidInputError,
  InvalidProjectPathError,
  PermissionDeniedError,
} from "../errors/index.js";

const SENSITIVE_FILE_NAMES = new Set([
  ".git-credentials",
  ".htpasswd",
  ".netrc",
  ".npmrc",
  ".pypirc",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "id_rsa",
]);

const SENSITIVE_FILE_EXTENSIONS = [".jks", ".key", ".keystore", ".p12", ".pem", ".pfx"] as const;

/** Converts a platform-specific relative path to forward slashes. */
export function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

/** Resolves an input path to an absolute, normalized path. */
export function normalizeProjectPath(input: string): string {
  if (input.trim().length === 0) {
    throw new InvalidInputError("A non-empty path is required.");
  }
  return path.resolve(input);
}

/**
 * Determines whether `target` is contained within `base` using path.relative
 * rather than a fragile string-prefix comparison. Both paths are resolved but
 * not required to exist.
 */
export function isWithinDirectory(base: string, target: string): boolean {
  const resolvedBase = path.resolve(base);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedBase, resolvedTarget);
  if (relative === "") return true;
  return !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

function permissionDenied(message: string, target: string, cause?: unknown): PermissionDeniedError {
  return new PermissionDeniedError(message, {
    ...(cause !== undefined ? { cause } : {}),
    details: { target },
  });
}

async function lstatAllowMissing(
  target: string,
): Promise<Awaited<ReturnType<typeof lstat>> | undefined> {
  try {
    return await lstat(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return undefined;
    throw permissionDenied("Unable to inspect the requested path safely.", target, error);
  }
}

/**
 * Resolves symbolic links and Windows junctions for a path that may not exist
 * yet by walking up to the nearest existing ancestor. Dangling links are
 * rejected as ambiguous: their eventual target cannot be verified safely.
 */
async function realpathAllowMissing(target: string): Promise<string> {
  const absoluteTarget = path.resolve(target);
  const missingSegments: string[] = [];
  let current = absoluteTarget;

  for (;;) {
    try {
      const resolved = await realpath(current);
      return path.join(resolved, ...missingSegments);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") {
        throw permissionDenied(
          "Unable to resolve the requested path safely.",
          absoluteTarget,
          error,
        );
      }

      const stats = await lstatAllowMissing(current);
      if (stats?.isSymbolicLink() === true) {
        throw permissionDenied(
          "The requested path contains a symbolic link that cannot be resolved.",
          absoluteTarget,
        );
      }

      const parent = path.dirname(current);
      if (parent === current) {
        return path.join(path.resolve(current), ...missingSegments);
      }
      missingSegments.unshift(path.basename(current));
      current = parent;
    }
  }
}

async function canonicalProjectRoot(projectRoot: string): Promise<string> {
  const resolved = path.resolve(projectRoot);
  try {
    return await realpath(resolved);
  } catch (error) {
    throw permissionDenied("The project root could not be resolved.", resolved, error);
  }
}

/**
 * Verifies that a target path resolves within the project root and throws
 * {@link PermissionDeniedError} otherwise. Symlinks and junctions are resolved
 * before the comparison. Inaccessible, looping or dangling link paths fail
 * closed instead of falling back to a lexical check.
 *
 * This check is not atomic. Callers must not treat it as protection against a
 * concurrent process replacing a path after validation.
 */
export async function assertWithinProject(projectRoot: string, target: string): Promise<string> {
  if (typeof target !== "string" || target.trim().length === 0) {
    throw new InvalidInputError("A non-empty target path is required.");
  }

  const root = await canonicalProjectRoot(projectRoot);
  const resolvedTarget = await realpathAllowMissing(path.resolve(target));

  if (!isWithinDirectory(root, resolvedTarget)) {
    throw permissionDenied("The requested path is outside the project directory.", target);
  }

  return resolvedTarget;
}

/** Calculates a project-relative path using forward slashes. */
export function relativePathFrom(base: string, target: string): string {
  return toPosixPath(path.relative(path.resolve(base), path.resolve(target)));
}

/**
 * Calculates a project-relative path after verifying the target stays within the
 * project boundary.
 */
export async function toProjectRelativePath(projectRoot: string, target: string): Promise<string> {
  const resolvedRoot = await canonicalProjectRoot(projectRoot);
  const resolved = await assertWithinProject(resolvedRoot, target);
  return relativePathFrom(resolvedRoot, resolved);
}

/**
 * Validates that a path points to an existing directory and returns its
 * canonical (symlink-resolved) absolute form.
 */
export async function validateProjectDirectory(input: string): Promise<string> {
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new InvalidProjectPathError("A non-empty project path is required.");
  }

  const resolved = path.resolve(input);

  let stats;
  try {
    stats = await stat(resolved);
  } catch (error) {
    throw new InvalidProjectPathError(
      `Project path does not exist or is inaccessible: ${resolved}`,
      {
        cause: error,
      },
    );
  }

  if (!stats.isDirectory()) {
    throw new InvalidProjectPathError(`Project path is not a directory: ${resolved}`);
  }

  try {
    return await realpath(resolved);
  } catch (error) {
    throw new InvalidProjectPathError(`Unable to resolve project path: ${resolved}`, {
      cause: error,
    });
  }
}

/**
 * Detects file names that commonly contain credentials or private key
 * material. This is a name-based heuristic for future scanners and is not a
 * substitute for careful secret handling.
 */
export function isSensitiveFilePath(relativePath: string): boolean {
  const normalized = toPosixPath(relativePath).replace(/^\.\//, "").replace(/\/+$/, "");
  const fileName = (normalized.split("/").at(-1) ?? "").toLowerCase();
  if (fileName.length === 0) return false;

  if (fileName === ".env" || fileName.startsWith(".env.")) return true;
  if (SENSITIVE_FILE_NAMES.has(fileName)) return true;
  return SENSITIVE_FILE_EXTENSIONS.some((extension) => fileName.endsWith(extension));
}

/**
 * Determines whether a project-relative path falls under a default-excluded
 * directory, matches a default-excluded file, or names a sensitive credential
 * file. Matching is case-insensitive for cross-platform consistency.
 */
export function isDefaultIgnoredPath(relativePath: string): boolean {
  const normalized = toPosixPath(relativePath).replace(/^\.\//, "").replace(/\/+$/, "");
  if (normalized.length === 0) return false;

  const segments = normalized.split("/");
  const fileName = (segments.at(-1) ?? "").toLowerCase();

  if (DEFAULT_IGNORED_FILES.some((entry) => entry.toLowerCase() === fileName)) return true;
  if (isSensitiveFilePath(normalized)) return true;

  return segments.some((segment) =>
    (DEFAULT_IGNORED_DIRECTORIES as readonly string[]).some(
      (entry) => entry.toLowerCase() === segment.toLowerCase(),
    ),
  );
}
