import { join } from "node:path";
import { FilesystemError } from "../errors/index.js";
import type { ProjectInfo } from "../types/index.js";
import { safeReadJson, statIfExists } from "../utils/fs.js";
import { assertWithinProject } from "../utils/paths.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads minimal, non-sensitive project metadata. This intentionally does not
 * scan the repository or infer frameworks; detection belongs to a later phase.
 */
export async function readProjectInfo(projectPath: string): Promise<ProjectInfo> {
  const packageJsonPath = await assertWithinProject(projectPath, join(projectPath, "package.json"));
  const packageJsonStats = await statIfExists(packageJsonPath);

  if (packageJsonStats !== undefined && !packageJsonStats.isFile()) {
    throw new FilesystemError(`Expected package.json to be a regular file: ${packageJsonPath}`);
  }

  const hasPackageJson = packageJsonStats?.isFile() === true;
  let name: string | undefined;
  let version: string | undefined;

  if (hasPackageJson) {
    const contents = await safeReadJson(packageJsonPath);
    if (isRecord(contents)) {
      const rawName = contents["name"];
      const rawVersion = contents["version"];
      if (typeof rawName === "string" && rawName.length > 0) name = rawName;
      if (typeof rawVersion === "string" && rawVersion.length > 0) version = rawVersion;
    }
  }

  const info: ProjectInfo = {
    projectPath,
    architecture: {
      frontend: false,
      backend: false,
      database: false,
      container: false,
      hints: [],
    },
    frameworks: [],
    hasPackageJson,
  };

  if (name !== undefined) info.name = name;
  if (version !== undefined) info.version = version;

  return info;
}
