import { mkdir, mkdtemp, rm, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

function assertTempDir(directory: string): void {
  const resolved = resolve(directory);
  const tempRoot = resolve(tmpdir());
  const relativePath = relative(tempRoot, resolved);

  if (
    relativePath === "" ||
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`Refusing to remove a directory outside the temporary directory: ${resolved}`);
  }
}

/** Creates an isolated temporary directory for a test. */
export async function createTempDir(prefix = "deplix-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** Recursively removes a temporary directory that is strictly inside the OS temp root. */
export async function removeTempDir(directory: string): Promise<void> {
  assertTempDir(directory);
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

/**
 * Creates a directory link without requiring elevation: a junction on Windows
 * and a regular directory symlink elsewhere. Returns false only when the
 * filesystem or environment does not support directory links.
 */
export async function tryCreateDirectoryLink(target: string, linkPath: string): Promise<boolean> {
  try {
    await symlink(resolve(target), linkPath, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES" || code === "EINVAL" || code === "ENOSYS") {
      return false;
    }
    if (code === "ENOTSUP") return false;
    throw error;
  }
}

/** Removes a directory link itself without traversing into or deleting the target. */
export async function removeDirectoryLink(linkPath: string): Promise<void> {
  try {
    if (process.platform === "win32") {
      await rmdir(linkPath);
    } else {
      await unlink(linkPath);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    if (code === "ENOTDIR" || code === "EINVAL") {
      await unlink(linkPath);
      return;
    }
    throw error;
  }
}

/** Writes a JSON file, creating parent directories as needed. */
export async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/** Writes a UTF-8 text file, creating parent directories as needed. */
export async function writeTextFile(filePath: string, value: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, value, "utf8");
}
