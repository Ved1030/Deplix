import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Creates an isolated temporary directory for a test. */
export async function createTempDir(prefix = "deplix-test-"): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/** Recursively removes a temporary directory. */
export async function removeTempDir(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
