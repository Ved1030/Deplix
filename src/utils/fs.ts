import { open, stat } from "node:fs/promises";
import * as fs from "node:fs";
import { DEFAULT_MAX_FILE_SIZE } from "../constants/index.js";
import { FilesystemError, InvalidInputError, isDeplixError } from "../errors/index.js";

const READ_CHUNK_SIZE = 64 * 1024;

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

/**
 * Reads a UTF-8 text file through a single file descriptor. Type, size and
 * content are checked on the same descriptor, so a file that grows after the
 * initial check still cannot exceed `maxBytes`. Filesystem failures are wrapped
 * in a Deplix error. This does not protect against a path being replaced before
 * it is opened; callers must validate project boundaries separately.
 */
export async function safeReadText(
  filePath: string,
  options: ReadFileOptions = {},
): Promise<string> {
  const maxBytes = resolveMaxBytes(options);

  let handle;
  try {
    handle = await open(filePath, "r");
  } catch (error) {
    throw new FilesystemError(`Unable to access file: ${filePath}`, { cause: error });
  }

  try {
    const stats = await handle.stat();

    if (!stats.isFile()) {
      throw new FilesystemError(`Expected a regular file: ${filePath}`);
    }

    if (stats.size > maxBytes) {
      throw new FilesystemError(`File exceeds the maximum allowed size: ${filePath}`, {
        details: { size: stats.size, maxBytes },
      });
    }

    const chunkSize = Math.min(READ_CHUNK_SIZE, Math.max(1, maxBytes + 1));
    const buffer = Buffer.allocUnsafe(chunkSize);
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, chunkSize, null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > maxBytes) {
        throw new FilesystemError(`File exceeds the maximum allowed size: ${filePath}`, {
          details: { maxBytes },
        });
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }

    return Buffer.concat(chunks, totalBytes).toString("utf8");
  } catch (error) {
    if (isDeplixError(error)) throw error;
    throw new FilesystemError(`Failed to read file: ${filePath}`, { cause: error });
  } finally {
    await handle.close().catch(() => undefined);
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

/**
 * Returns file information when the path exists, `undefined` when it does not,
 * and throws a {@link FilesystemError} for any other failure. Security-sensitive
 * callers must use this instead of treating every stat failure as "missing".
 */
export async function statIfExists(target: string) {
  try {
    return await stat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new FilesystemError(`Unable to access path: ${target}`, { cause: error });
  }
}

/** Returns true when the path exists and is accessible. */
export async function pathExists(target: string): Promise<boolean> {
  return (await statIfExists(target)) !== undefined;
}

/** Returns true when the path exists and is a regular file. */
export async function fileExists(target: string): Promise<boolean> {
  return (await statIfExists(target))?.isFile() ?? false;
}

/** Returns true when the path exists and is a directory. */
export async function directoryExists(target: string): Promise<boolean> {
  return (await statIfExists(target))?.isDirectory() ?? false;
}

/**
 * Synchronously reads a UTF-8 text file with size limit.
 * Used for scanning source files for environment variable references.
 */
export function safeReadTextSync(filePath: string, options: ReadFileOptions = {}): string {
  const maxBytes = resolveMaxBytes(options);

  const stats = fs.statSync(filePath);

  if (!stats.isFile()) {
    throw new FilesystemError(`Expected a regular file: ${filePath}`);
  }

  if (stats.size > maxBytes) {
    throw new FilesystemError(`File exceeds the maximum allowed size: ${filePath}`, {
      details: { size: stats.size, maxBytes },
    });
  }

  const buffer = Buffer.allocUnsafe(stats.size);
  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buffer, 0, stats.size, 0);
    return buffer.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}
