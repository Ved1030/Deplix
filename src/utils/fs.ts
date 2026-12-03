import { readFile, stat } from "node:fs/promises";
import { DEFAULT_MAX_FILE_SIZE } from "../constants/index.js";
import { FilesystemError, InvalidInputError, isDeplixError } from "../errors/index.js";

/** Options shared by safe file readers. */
export interface ReadFileOptions {
  /** Maximum number of bytes to read. Defaults to {@link DEFAULT_MAX_FILE_SIZE}. */
  maxBytes?: number;
}

function resolveMaxBytes(options: ReadFileOptions): number {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_FILE_SIZE;
  if (!Number.isFinite(maxBytes) || maxBytes < 0) {
    throw new InvalidInputError("The maxBytes option must be a non-negative finite number.");
  }
  return maxBytes;
}

async function assertReadableFile(filePath: string, maxBytes: number): Promise<void> {
  let stats;
  try {
    stats = await stat(filePath);
  } catch (error) {
    throw new FilesystemError(`Unable to access file: ${filePath}`, { cause: error });
  }

  if (!stats.isFile()) {
    throw new FilesystemError(`Expected a regular file: ${filePath}`);
  }

  if (stats.size > maxBytes) {
    throw new FilesystemError(`File exceeds the maximum allowed size: ${filePath}`, {
      details: { size: stats.size, maxBytes },
    });
  }
}

/**
 * Reads a UTF-8 text file after checking that it is a regular file within the
 * configured size limit. Filesystem failures are wrapped in a Deplix error.
 */
export async function safeReadText(
  filePath: string,
  options: ReadFileOptions = {},
): Promise<string> {
  const maxBytes = resolveMaxBytes(options);
  await assertReadableFile(filePath, maxBytes);

  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if (isDeplixError(error)) throw error;
    throw new FilesystemError(`Failed to read file: ${filePath}`, { cause: error });
  }
}

/**
 * Reads and parses a JSON file. Invalid JSON raises {@link InvalidInputError}
 * without including the file contents in the error message.
 */
export async function safeReadJson<T = unknown>(
  filePath: string,
  options: ReadFileOptions = {},
): Promise<T> {
  const text = await safeReadText(filePath, options);

  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new InvalidInputError(`Invalid JSON in file: ${filePath}`, { cause: error });
  }
}

/** Returns true when the path exists and is accessible. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** Returns true when the path exists and is a regular file. */
export async function fileExists(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isFile();
  } catch {
    return false;
  }
}

/** Returns true when the path exists and is a directory. */
export async function directoryExists(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}
