import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectGitBranch } from "../../../../src/cli/tui/git.js";
import { createTempDir, removeTempDir } from "../../../helpers/temp.js";

const directories: string[] = [];

async function tempWorkspace(): Promise<string> {
  const directory = await createTempDir("deplix-git-");
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => removeTempDir(directory)));
});

describe("Git branch detection", () => {
  it("reads a branch name from a workspace .git directory", async () => {
    const workspace = await tempWorkspace();
    await mkdir(join(workspace, ".git"));
    await writeFile(join(workspace, ".git", "HEAD"), "ref: refs/heads/feature/ui\n", "utf8");
    await expect(detectGitBranch(workspace)).resolves.toBe("feature/ui");
  });

  it("reports detached HEADs with a short commit identifier", async () => {
    const workspace = await tempWorkspace();
    await mkdir(join(workspace, ".git"));
    const sha = "0123456789abcdef0123456789abcdef01234567";
    await writeFile(join(workspace, ".git", "HEAD"), `${sha}\n`, "utf8");
    await expect(detectGitBranch(workspace)).resolves.toBe("detached@0123456789ab");
  });

  it("ignores worktree pointer files and malformed heads", async () => {
    const pointer = await tempWorkspace();
    await writeFile(join(pointer, ".git"), "gitdir: ../outside\n", "utf8");
    await expect(detectGitBranch(pointer)).resolves.toBeUndefined();

    const malformed = await tempWorkspace();
    await mkdir(join(malformed, ".git"));
    await writeFile(join(malformed, ".git", "HEAD"), "ref: notes\n", "utf8");
    await expect(detectGitBranch(malformed)).resolves.toBeUndefined();
  });

  it("returns undefined for missing or inaccessible metadata", async () => {
    const workspace = await tempWorkspace();
    await expect(detectGitBranch(workspace)).resolves.toBeUndefined();
    await expect(detectGitBranch(join(workspace, "missing"))).resolves.toBeUndefined();
  });

  it("bounds long branch names", async () => {
    const workspace = await tempWorkspace();
    await mkdir(join(workspace, ".git"));
    await writeFile(
      join(workspace, ".git", "HEAD"),
      `ref: refs/heads/${"a".repeat(200)}\n`,
      "utf8",
    );
    await expect(detectGitBranch(workspace)).resolves.toBe("a".repeat(80));
  });

  it("ignores oversized HEAD data and non-file HEAD entries", async () => {
    const large = await tempWorkspace();
    await mkdir(join(large, ".git"));
    await writeFile(join(large, ".git", "HEAD"), `ref: refs/heads/${"x".repeat(4096)}\n`);
    await expect(detectGitBranch(large)).resolves.toBeUndefined();
    const directory = await tempWorkspace();
    await mkdir(join(directory, ".git", "HEAD"), { recursive: true });
    await expect(detectGitBranch(directory)).resolves.toBeUndefined();
  });
});
