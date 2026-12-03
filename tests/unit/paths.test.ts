import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  InvalidInputError,
  InvalidProjectPathError,
  PermissionDeniedError,
} from "../../src/errors/index.js";
import {
  assertWithinProject,
  isDefaultIgnoredPath,
  isSensitiveFilePath,
  isWithinDirectory,
  normalizeProjectPath,
  relativePathFrom,
  toProjectRelativePath,
  validateProjectDirectory,
} from "../../src/utils/paths.js";
import {
  createTempDir,
  removeDirectoryLink,
  removeTempDir,
  tryCreateDirectoryLink,
} from "../helpers/temp.js";

const tempDirs: string[] = [];

async function makeTemp(): Promise<string> {
  const directory = await createTempDir("deplix-paths-");
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => removeTempDir(directory)));
});

describe("isWithinDirectory", () => {
  it("accepts the base directory and descendants", async () => {
    const base = await makeTemp();
    expect(isWithinDirectory(base, base)).toBe(true);
    expect(isWithinDirectory(base, join(base, "src", "index.ts"))).toBe(true);
  });

  it("rejects parents, siblings and prefix lookalikes", async () => {
    const parent = await makeTemp();
    const base = join(parent, "project");
    await mkdir(base);

    expect(isWithinDirectory(base, parent)).toBe(false);
    expect(isWithinDirectory(base, join(parent, "project-other"))).toBe(false);
    expect(isWithinDirectory(base, join(base, "..", "escape"))).toBe(false);
  });
});

describe("normalizeProjectPath", () => {
  it("resolves relative paths", async () => {
    const base = await makeTemp();
    expect(normalizeProjectPath(join(base, "a", "..", "b"))).toBe(join(base, "b"));
  });

  it("rejects empty input", () => {
    expect(() => normalizeProjectPath("   ")).toThrow(InvalidInputError);
  });
});

describe("validateProjectDirectory", () => {
  it("returns the canonical path for a directory", async () => {
    const base = await makeTemp();
    expect(await validateProjectDirectory(base)).toBe(await realpath(base));
  });

  it("rejects missing paths", async () => {
    const base = await makeTemp();
    await expect(validateProjectDirectory(join(base, "missing"))).rejects.toBeInstanceOf(
      InvalidProjectPathError,
    );
  });

  it("rejects file paths", async () => {
    const base = await makeTemp();
    const filePath = join(base, "file.txt");
    await writeFile(filePath, "content", "utf8");

    await expect(validateProjectDirectory(filePath)).rejects.toBeInstanceOf(
      InvalidProjectPathError,
    );
  });

  it("rejects empty input", async () => {
    await expect(validateProjectDirectory(" ")).rejects.toBeInstanceOf(InvalidProjectPathError);
  });
});

describe("assertWithinProject", () => {
  it("accepts paths inside the project, including missing files", async () => {
    const base = await makeTemp();
    const resolved = await assertWithinProject(base, join(base, "src", "missing.ts"));
    expect(isWithinDirectory(await realpath(base), resolved)).toBe(true);
  });

  it("rejects directory traversal", async () => {
    const base = await makeTemp();
    await expect(assertWithinProject(base, join(base, "..", "outside.txt"))).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it("rejects absolute paths outside the project", async () => {
    const base = await makeTemp();
    const outside = await makeTemp();
    await expect(assertWithinProject(base, join(outside, "file.txt"))).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it("rejects directory-link escapes (symlink on POSIX, junction on Windows)", async (context) => {
    const root = await makeTemp();
    const project = join(root, "project");
    const outside = join(root, "outside");
    await mkdir(project);
    await mkdir(outside);

    const linkPath = join(project, "linked");
    if (!(await tryCreateDirectoryLink(outside, linkPath))) {
      context.skip("Directory links are not supported by this filesystem or environment.");
      return;
    }

    try {
      await writeFile(join(outside, "secret.txt"), "secret", "utf8");

      await expect(
        assertWithinProject(project, join(linkPath, "secret.txt")),
      ).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(
        assertWithinProject(project, join(linkPath, "missing.txt")),
      ).rejects.toBeInstanceOf(PermissionDeniedError);
      await expect(
        toProjectRelativePath(project, join(linkPath, "secret.txt")),
      ).rejects.toBeInstanceOf(PermissionDeniedError);
    } finally {
      await removeDirectoryLink(linkPath);
    }
  });

  it("rejects dangling directory links instead of treating them as missing", async (context) => {
    const root = await makeTemp();
    const project = join(root, "project");
    const outside = join(root, "outside");
    await mkdir(project);
    await mkdir(outside);

    const linkPath = join(project, "linked");
    if (!(await tryCreateDirectoryLink(outside, linkPath))) {
      context.skip("Directory links are not supported by this filesystem or environment.");
      return;
    }

    try {
      await rm(outside, { recursive: true, force: true });

      await expect(
        assertWithinProject(project, join(linkPath, "future.txt")),
      ).rejects.toBeInstanceOf(PermissionDeniedError);
    } finally {
      await removeDirectoryLink(linkPath);
    }
  });

  it("accepts directory links that resolve inside the project", async (context) => {
    const root = await makeTemp();
    const project = join(root, "project");
    const inside = join(project, "inside");
    await mkdir(inside, { recursive: true });

    const linkPath = join(project, "inside-link");
    if (!(await tryCreateDirectoryLink(inside, linkPath))) {
      context.skip("Directory links are not supported by this filesystem or environment.");
      return;
    }

    try {
      const resolved = await assertWithinProject(project, join(linkPath, "safe.txt"));
      expect(resolved).toBe(join(await realpath(inside), "safe.txt"));
    } finally {
      await removeDirectoryLink(linkPath);
    }
  });

  it("rejects empty target input", async () => {
    const base = await makeTemp();
    await expect(assertWithinProject(base, " ")).rejects.toBeInstanceOf(InvalidInputError);
  });
});

describe("relative path helpers", () => {
  it("produces forward-slash relative paths", async () => {
    const base = await makeTemp();
    expect(relativePathFrom(base, join(base, "src", "index.ts"))).toBe("src/index.ts");
    expect(await toProjectRelativePath(base, join(base, "src", "index.ts"))).toBe("src/index.ts");
  });

  it("rejects outside targets when computing project-relative paths", async () => {
    const base = await makeTemp();
    await expect(toProjectRelativePath(base, join(base, "..", "x"))).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });
});

describe("isDefaultIgnoredPath", () => {
  it("recognizes default excluded directories and files", () => {
    expect(isDefaultIgnoredPath("node_modules/pkg/index.js")).toBe(true);
    expect(isDefaultIgnoredPath(".git/config")).toBe(true);
    expect(isDefaultIgnoredPath("dist/index.js")).toBe(true);
    expect(isDefaultIgnoredPath("coverage/report.html")).toBe(true);
    expect(isDefaultIgnoredPath("package-lock.json")).toBe(true);
    expect(isDefaultIgnoredPath("./node_modules/pkg/index.js")).toBe(true);
    expect(isDefaultIgnoredPath("src\\node_modules\\pkg\\index.js")).toBe(true);
  });

  it("matches default exclusions case-insensitively", () => {
    expect(isDefaultIgnoredPath("NODE_MODULES/pkg/index.js")).toBe(true);
    expect(isDefaultIgnoredPath(".GIT/config")).toBe(true);
    expect(isDefaultIgnoredPath("PACKAGE-LOCK.JSON")).toBe(true);
  });

  it("excludes common credential files by default", () => {
    expect(isDefaultIgnoredPath(".env")).toBe(true);
    expect(isDefaultIgnoredPath(".env.local")).toBe(true);
    expect(isDefaultIgnoredPath("deploy/.env.production")).toBe(true);
    expect(isDefaultIgnoredPath(".npmrc")).toBe(true);
    expect(isDefaultIgnoredPath("keys/server.pem")).toBe(true);
    expect(isDefaultIgnoredPath("id_ed25519")).toBe(true);
  });

  it("allows ordinary project files", () => {
    expect(isDefaultIgnoredPath("src/index.ts")).toBe(false);
    expect(isDefaultIgnoredPath("environment.ts")).toBe(false);
    expect(isDefaultIgnoredPath("")).toBe(false);
  });
});

describe("isSensitiveFilePath", () => {
  it("detects credential-like file names", () => {
    expect(isSensitiveFilePath(".env")).toBe(true);
    expect(isSensitiveFilePath("config/.env.staging")).toBe(true);
    expect(isSensitiveFilePath(".git-credentials")).toBe(true);
    expect(isSensitiveFilePath("private.pfx")).toBe(true);
  });

  it("does not flag ordinary files", () => {
    expect(isSensitiveFilePath("src/config.ts")).toBe(false);
    expect(isSensitiveFilePath("environment.md")).toBe(false);
  });
});
