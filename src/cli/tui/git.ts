import { open, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { assertWithinProject } from "../../utils/paths.js";

const MAX_HEAD_BYTES = 4096;
const MAX_BRANCH_LENGTH = 80;

function parseHead(contents: string): string | undefined {
  const text = contents.slice(0, MAX_HEAD_BYTES).trim();
  const reference = /^ref:\s*refs\/heads\/(.+)$/m.exec(text);
  if (reference?.[1]) return reference[1].trim().slice(0, MAX_BRANCH_LENGTH);
  if (/^[0-9a-f]{7,64}$/i.test(text)) return `detached@${text.slice(0, 12)}`;
  return undefined;
}

/**
 * Reads the current Git branch using a bounded read of the workspace `.git`
 * directory. Project commands are never executed and worktree pointer files are
 * ignored to keep the read inside the workspace boundary.
 */
export async function detectGitBranch(workspace: string): Promise<string | undefined> {
  try {
    const directory = resolve(workspace, ".git");
    const info = await lstat(directory);
    if (!info.isDirectory()) return undefined;
    const head = join(directory, "HEAD");
    if (!(await lstat(head)).isFile()) return undefined;
    const file = await open(await assertWithinProject(workspace, head), "r");
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_HEAD_BYTES) return undefined;
      const buffer = Buffer.alloc(MAX_HEAD_BYTES + 1);
      const { bytesRead } = await file.read(buffer);
      return bytesRead <= MAX_HEAD_BYTES
        ? parseHead(buffer.toString("utf8", 0, bytesRead))
        : undefined;
    } finally {
      await file.close();
    }
  } catch {
    return undefined;
  }
}
