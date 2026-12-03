import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_IGNORED_DIRECTORIES, DEFAULT_IGNORED_FILES } from "../constants/index.js";
import {
  InvalidInputError,
  InvalidProjectPathError,
  PermissionDeniedError,
} from "../errors/index.js";

/** Converts a platform-specific relative path to forward slashes. */
export function toPosixPath(value: string): string {
  return value.split(path.sep).join("/");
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

/**
 * Resolves symbolic links for a path that may not exist yet by walking up to the
 * nearest existing ancestor. This prevents symlink and Windows junction escapes
 * from bypassing project boundary checks.
 */
async function realpathAllowMissing(target: string): Promise<string> {
  try {
    return await realpath(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
    const parent = path.dirname(target);
    if (parent === target) return path.resolve(target);
    return path.join(await realpathAllowMissing(parent), path.basename(target));
  }
}

/**
 * Verifies that a target path resolves within the project root and throws
 * {@link PermissionDeniedError} otherwise. Symlinks and junctions are resolved
 * before the comparison.
 */
export async function assertWithinProject(projectRoot: string, target: string): Promise<string> {
  if (typeof target !== "string" || target.trim().length === 0) {
    throw new InvalidInputError("A non-empty target path is required.");
  }

  const root = await realpathAllowMissing(path.resolve(projectRoot));
  const resolvedTarget = await realpathAllowMissing(path.resolve(target));

  if (!isWithinDirectory(root, resolvedTarget)) {
    throw new PermissionDeniedError("The requested path is outside the project directory.", {
      details: { target },
    });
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
  const resolvedRoot = await realpathAllowMissing(path.resolve(projectRoot));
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
 * Determines whether a project-relative path falls under a default-excluded
 * directory or matches a default-excluded file.
 */
export function isDefaultIgnoredPath(relativePath: string): boolean {
  const normalized = toPosixPath(relativePath).replace(/^\.\//, "").replace(/\/+$/, "");
  if (normalized.length === 0) return false;

  const segments = normalized.split("/");
  const fileName = segments.at(-1) ?? "";

  if (DEFAULT_IGNORED_FILES.includes(fileName)) return true;

  return segments.some((segment) =>
    (DEFAULT_IGNORED_DIRECTORIES as readonly string[]).includes(segment),
  );
}
