import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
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
  isWithinDirectory,
  normalizeProjectPath,
  relativePathFrom,
  toProjectRelativePath,
  validateProjectDirectory,
} from "../../src/utils/paths.js";
import { createTempDir, removeTempDir } from "../helpers/temp.js";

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

  it.skipIf(process.platform === "win32")(
    "resolves directory links to their real target",
    async (context) => {
      const base = await makeTemp();
      const outside = await makeTemp();
      const linkPath = join(base, "linked");

      try {
        await symlink(outside, linkPath, "dir");
      } catch {
        context.skip();
        return;
      }

      await expect(assertWithinProject(base, join(linkPath, "secret.txt"))).rejects.toBeInstanceOf(
        PermissionDeniedError,
      );
    },
  );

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
  });

  it("allows ordinary project files", () => {
    expect(isDefaultIgnoredPath("src/index.ts")).toBe(false);
    expect(isDefaultIgnoredPath("")).toBe(false);
  });
});
