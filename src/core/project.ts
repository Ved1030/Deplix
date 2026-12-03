import { join } from "node:path";
import type { ProjectInfo } from "../types/index.js";
import { fileExists, safeReadJson } from "../utils/fs.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads minimal, non-sensitive project metadata. This intentionally does not
 * scan the repository or infer frameworks; detection belongs to a later phase.
 */
export async function readProjectInfo(projectPath: string): Promise<ProjectInfo> {
  const packageJsonPath = join(projectPath, "package.json");
  const hasPackageJson = await fileExists(packageJsonPath);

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
