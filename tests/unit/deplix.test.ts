import { mkdir, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Deplix } from "../../src/core/index.js";
import { DEFAULT_CONFIG_FILENAME, VERSION } from "../../src/constants/index.js";
import {
  DeplixError,
  FeatureNotImplementedError,
  FilesystemError,
  InvalidInputError,
  InvalidProjectPathError,
} from "../../src/errors/index.js";
import { createTempDir, removeTempDir, writeJsonFile, writeTextFile } from "../helpers/temp.js";

const tempDirs: string[] = [];

async function makeProject(packageJson?: Record<string, unknown>): Promise<string> {
  const directory = await createTempDir("deplix-core-");
  tempDirs.push(directory);
  if (packageJson !== undefined) {
    await writeJsonFile(join(directory, "package.json"), packageJson);
  }
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => removeTempDir(directory)));
});

describe("Deplix initialization", () => {
  it("exposes the package version", () => {
    expect(new Deplix().version).toBe(VERSION);
  });

  it("rejects access before initialization", () => {
    const deplix = new Deplix();

    expect(deplix.isInitialized).toBe(false);
    expect(() => deplix.config).toThrow(DeplixError);
    expect(() => deplix.projectInfo).toThrow(DeplixError);
  });

  it("initializes configuration and project metadata", async () => {
    const projectPath = await makeProject({ name: "example-app", version: "1.2.3" });
    const deplix = new Deplix({ projectPath });

    const returned = await deplix.initialize();
    const canonicalPath = await realpath(projectPath);

    expect(returned).toBe(deplix);
    expect(deplix.isInitialized).toBe(true);
    expect(deplix.config.projectPath).toBe(canonicalPath);
    expect(deplix.config.logging.level).toBe("silent");
    expect(deplix.logger.currentLevel).toBe("silent");
    expect(deplix.projectInfo.hasPackageJson).toBe(true);
    expect(deplix.projectInfo.name).toBe("example-app");
    expect(deplix.projectInfo.version).toBe("1.2.3");
    expect(deplix.projectInfo.frameworks).toEqual([]);
    expect(deplix.projectInfo.architecture).toEqual({
      frontend: false,
      backend: false,
      database: false,
      container: false,
      hints: [],
    });
  });

  it("handles projects without a package.json", async () => {
    const projectPath = await makeProject();
    const deplix = new Deplix({ projectPath });

    await deplix.initialize();

    expect(deplix.projectInfo.hasPackageJson).toBe(false);
    expect(deplix.projectInfo.name).toBeUndefined();
    expect(deplix.projectInfo.version).toBeUndefined();
  });

  it("is idempotent across repeated and concurrent initialization", async () => {
    const projectPath = await makeProject();
    const deplix = new Deplix({ projectPath });

    const [first, second] = await Promise.all([deplix.initialize(), deplix.initialize()]);
    const config = deplix.config;
    const third = await deplix.initialize();

    expect(first).toBe(deplix);
    expect(second).toBe(deplix);
    expect(third).toBe(deplix);
    expect(deplix.config).toBe(config);
  });

  it("loads project configuration and applies explicit overrides", async () => {
    const projectPath = await makeProject();
    await writeJsonFile(join(projectPath, DEFAULT_CONFIG_FILENAME), {
      logging: { level: "warn" },
      repairs: { mode: "ai" },
    });

    const deplix = new Deplix({
      projectPath,
      logging: { level: "info", color: false },
      config: { repairs: { requireApproval: false } },
    });
    await deplix.initialize();

    expect(deplix.config.logging).toEqual({ level: "info", color: false });
    expect(deplix.config.repairs).toEqual({ mode: "ai", requireApproval: false });
    expect(deplix.logger.currentLevel).toBe("info");
  });

  it("does not modify the project during initialization", async () => {
    const projectPath = await makeProject({ name: "untouched" });
    const before = await readdir(projectPath);

    const deplix = new Deplix({ projectPath });
    await deplix.initialize();

    expect(await readdir(projectPath)).toEqual(before);
    expect(deplix.projectInfo.name).toBe("untouched");
  });

  it("rejects invalid project paths", async () => {
    const projectPath = await makeProject();
    const deplix = new Deplix({ projectPath: join(projectPath, "missing") });

    await expect(deplix.initialize()).rejects.toBeInstanceOf(InvalidProjectPathError);
    expect(deplix.isInitialized).toBe(false);
  });

  it("propagates invalid package.json errors", async () => {
    const projectPath = await makeProject();
    await writeTextFile(join(projectPath, "package.json"), "{ invalid");
    const deplix = new Deplix({ projectPath });

    await expect(deplix.initialize()).rejects.toBeInstanceOf(InvalidInputError);
    expect(deplix.isInitialized).toBe(false);
  });

  it("fails closed when package.json is not a regular file", async () => {
    const projectPath = await makeProject();
    await mkdir(join(projectPath, "package.json"));
    const deplix = new Deplix({ projectPath });

    await expect(deplix.initialize()).rejects.toBeInstanceOf(FilesystemError);
    expect(deplix.isInitialized).toBe(false);
  });
});

describe("Deplix future features", () => {
  it("rejects unimplemented features with NOT_IMPLEMENTED before initialization", async () => {
    const deplix = new Deplix();

    await expect(deplix.scan()).rejects.toMatchObject({ code: "NOT_IMPLEMENTED" });
    await expect(deplix.fix({ mode: "basic" })).rejects.toMatchObject({
      code: "NOT_IMPLEMENTED",
    });
    await expect(deplix.repair({ mode: "basic" })).rejects.toMatchObject({
      code: "NOT_IMPLEMENTED",
    });
  });

  it("reports that scanning and fixes are not implemented", async () => {
    const projectPath = await makeProject();
    const deplix = new Deplix({ projectPath });
    await deplix.initialize();

    await expect(deplix.scan()).rejects.toBeInstanceOf(FeatureNotImplementedError);
    await expect(deplix.fix({ mode: "basic" })).rejects.toBeInstanceOf(FeatureNotImplementedError);
    await expect(deplix.repair({ mode: "basic" })).rejects.toBeInstanceOf(
      FeatureNotImplementedError,
    );
  });
});
