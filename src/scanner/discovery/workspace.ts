import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_IGNORED_DIRECTORIES,
  DEFAULT_IGNORED_FILES,
  DEFAULT_MAX_TOTAL_BYTES_READ,
} from "../../constants/index.js";
import type { CancellationToken } from "../../cli/utils/cancellation.js";
import type {
  FileInventory,
  FileMetadata,
  DirectoryMetadata,
  InventoryEntry,
  InventoryStats,
  ScannerConfig,
} from "../types/index.js";

const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  maxFileSize: 5 * 1024 * 1024,
  maxFiles: 10000,
  maxDirectoryDepth: 50,
  maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
  maxConcurrency: 16,
  scanTimeoutMs: 120_000,
  ignoredDirectories: DEFAULT_IGNORED_DIRECTORIES,
  ignoredFiles: DEFAULT_IGNORED_FILES,
  enableEnvironmentDiscovery: true,
  environmentDiscoveryPolicy: "safe",
};

export interface DiscoveryOptions {
  projectRoot: string;
  config?: Partial<ScannerConfig>;
  cancellationToken: CancellationToken;
  onProgress?: (stats: Partial<InventoryStats>) => void;
}

function createDefaultConfig(overrides?: Partial<ScannerConfig>): ScannerConfig {
  return { ...DEFAULT_SCANNER_CONFIG, ...overrides };
}

function shouldIgnoreDirectory(dirName: string, ignoredDirectories: readonly string[]): boolean {
  const lower = dirName.toLowerCase();
  return ignoredDirectories.some((ignored) => ignored.toLowerCase() === lower);
}

function shouldIgnoreFile(fileName: string, ignoredFiles: readonly string[]): boolean {
  const lower = fileName.toLowerCase();
  return ignoredFiles.some((ignored) => ignored.toLowerCase() === lower);
}

async function isSpecialFile(filePath: string): Promise<boolean> {
  try {
    const stats = await lstat(filePath);
    return !stats.isFile() && !stats.isDirectory();
  } catch {
    return true;
  }
}

async function walkDirectory(
  absoluteRoot: string,
  currentDir: string,
  depth: number,
  config: ScannerConfig,
  cancellationToken: CancellationToken,
  entries: InventoryEntry[],
  filesByExtension: Map<string, FileMetadata[]>,
  filesByDirectory: Map<string, FileMetadata[]>,
  stats: InventoryStats,
  onProgress?: (stats: Partial<InventoryStats>) => void,
): Promise<void> {
  if (depth > config.maxDirectoryDepth) {
    stats.skippedEntries++;
    return;
  }

  if (stats.totalFiles >= config.maxFiles) {
    return;
  }

  if (stats.totalBytes >= config.maxTotalBytesRead) {
    return;
  }

  cancellationToken.throwIfCancelled();

  let dirEntries: string[];
  try {
    dirEntries = await readdir(currentDir);
  } catch {
    stats.errors++;
    return;
  }

  stats.scannedDirectories++;

  for (const entryName of dirEntries) {
    cancellationToken.throwIfCancelled();

    if (stats.totalFiles >= config.maxFiles) break;
    if (stats.totalBytes >= config.maxTotalBytesRead) break;

    const absolutePath = path.join(currentDir, entryName);
    const relativePath = path.relative(absoluteRoot, absolutePath);
    const posixRelativePath = relativePath.replace(/\\/g, "/");

    let entryStats;
    try {
      entryStats = await lstat(absolutePath);
    } catch {
      stats.errors++;
      continue;
    }

    if (entryStats.isDirectory()) {
      if (
        shouldIgnoreDirectory(entryName, config.ignoredDirectories) ||
        config.projectIgnoreMatcher?.(posixRelativePath, true)
      ) {
        stats.skippedEntries++;
        continue;
      }

      const dirMeta: DirectoryMetadata = {
        relativePath: posixRelativePath,
        absolutePath,
        isDirectory: true,
      };
      entries.push(dirMeta);

      await walkDirectory(
        absoluteRoot,
        absolutePath,
        depth + 1,
        config,
        cancellationToken,
        entries,
        filesByExtension,
        filesByDirectory,
        stats,
        onProgress,
      );
    } else if (entryStats.isFile()) {
      if (
        shouldIgnoreFile(entryName, config.ignoredFiles) ||
        config.projectIgnoreMatcher?.(posixRelativePath, false)
      ) {
        stats.skippedEntries++;
        continue;
      }

      if (entryStats.size > config.maxFileSize) {
        stats.skippedEntries++;
        continue;
      }

      if (await isSpecialFile(absolutePath)) {
        stats.skippedEntries++;
        continue;
      }

      const extension = /^Dockerfile(?:\.|$)/i.test(entryName)
        ? ".dockerfile"
        : path.extname(entryName).toLowerCase();
      const fileMeta: FileMetadata = {
        relativePath: posixRelativePath,
        absolutePath,
        size: entryStats.size,
        extension,
        isDirectory: false,
        modifiedAt: entryStats.mtimeMs,
      };

      entries.push(fileMeta);
      stats.totalFiles++;
      stats.totalBytes += entryStats.size;

      const extList = filesByExtension.get(extension) ?? [];
      extList.push(fileMeta);
      filesByExtension.set(extension, extList);

      const dirKey = path.dirname(posixRelativePath) || ".";
      const dirList = filesByDirectory.get(dirKey) ?? [];
      dirList.push(fileMeta);
      filesByDirectory.set(dirKey, dirList);

      if (onProgress && stats.totalFiles % 100 === 0) {
        onProgress({ totalFiles: stats.totalFiles, totalBytes: stats.totalBytes });
      }
    } else {
      stats.skippedEntries++;
    }
  }
}

export async function discoverWorkspace(options: DiscoveryOptions): Promise<FileInventory> {
  const config = createDefaultConfig(options.config);
  const absoluteRoot = path.resolve(options.projectRoot);

  // Validate workspace before starting discovery
  try {
    const rootStats = await lstat(absoluteRoot);
    if (!rootStats.isDirectory()) {
      throw new Error(`Workspace path is not a directory: ${absoluteRoot}`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`Workspace does not exist: ${absoluteRoot}`, { cause: error });
    }
    if ((error as NodeJS.ErrnoException).code === "EACCES") {
      throw new Error(`Permission denied accessing workspace: ${absoluteRoot}`, { cause: error });
    }
    throw error;
  }

  const entries: InventoryEntry[] = [];
  const filesByExtension = new Map<string, FileMetadata[]>();
  const filesByDirectory = new Map<string, FileMetadata[]>();

  const stats: InventoryStats = {
    totalFiles: 0,
    totalDirectories: 0,
    totalBytes: 0,
    scannedDirectories: 0,
    skippedEntries: 0,
    errors: 0,
  };

  const rootDirMeta: DirectoryMetadata = {
    relativePath: ".",
    absolutePath: absoluteRoot,
    isDirectory: true,
  };
  entries.push(rootDirMeta);
  stats.totalDirectories = 1;

  await walkDirectory(
    absoluteRoot,
    absoluteRoot,
    0,
    config,
    options.cancellationToken,
    entries,
    filesByExtension,
    filesByDirectory,
    stats,
    options.onProgress,
  );

  const inventory: FileInventory = {
    projectRoot: absoluteRoot,
    entries: Object.freeze([...entries]),
    filesByExtension: Object.freeze(new Map(filesByExtension)),
    filesByDirectory: Object.freeze(new Map(filesByDirectory)),
    stats: Object.freeze({ ...stats }),
  };

  return inventory;
}

export function getFilesByExtension(
  inventory: FileInventory,
  extension: string,
): readonly FileMetadata[] {
  return inventory.filesByExtension.get(extension.toLowerCase()) ?? [];
}

export function getFilesByDirectory(
  inventory: FileInventory,
  directory: string,
): readonly FileMetadata[] {
  return inventory.filesByDirectory.get(directory) ?? [];
}

export function getAllFiles(inventory: FileInventory): readonly FileMetadata[] {
  return inventory.entries.filter((entry): entry is FileMetadata => !entry.isDirectory);
}

export function getAllDirectories(inventory: FileInventory): readonly DirectoryMetadata[] {
  return inventory.entries.filter((entry): entry is DirectoryMetadata => entry.isDirectory);
}

export function findFilesMatching(
  inventory: FileInventory,
  predicate: (file: FileMetadata) => boolean,
): readonly FileMetadata[] {
  return getAllFiles(inventory).filter(predicate);
}
