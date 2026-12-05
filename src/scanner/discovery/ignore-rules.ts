import path from "node:path";
import { readFileSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { DEFAULT_IGNORED_DIRECTORIES, DEFAULT_IGNORED_FILES } from "../../constants/index.js";
import { safeReadText } from "../../utils/fs.js";
import { assertWithinProject } from "../../utils/paths.js";

export interface IgnoreRule {
  readonly pattern: string;
  readonly isNegation: boolean;
  readonly isDirectoryOnly: boolean;
  readonly source: string;
  readonly lineNumber: number;
}

export interface ParsedIgnoreFile {
  readonly rules: readonly IgnoreRule[];
  readonly sourcePath: string;
}

function parseGitignoreContent(content: string, sourcePath: string): ParsedIgnoreFile {
  const lines = content.split(/\r?\n/);
  const rules: IgnoreRule[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? "";

    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }

    let isNegation = false;
    let pattern = line;

    if (line.startsWith("!")) {
      isNegation = true;
      pattern = line.slice(1).trim();
    }

    if (pattern.length === 0) continue;

    const isDirectoryOnly = pattern.endsWith("/");
    if (isDirectoryOnly) {
      pattern = pattern.slice(0, -1);
    }

    rules.push({
      pattern,
      isNegation,
      isDirectoryOnly,
      source: sourcePath,
      lineNumber: i + 1,
    });
  }

  return { rules: Object.freeze(rules), sourcePath };
}

function matchPattern(
  pattern: string,
  relativePath: string,
  isDirectory: boolean,
  isDirectoryOnly: boolean,
): boolean {
  if (isDirectoryOnly && !isDirectory) {
    return false;
  }

  const regexPattern = globToRegex(pattern);
  const regex = new RegExp(`^${regexPattern}$`);

  return regex.test(relativePath) || regex.test(path.basename(relativePath));
}

function globToRegex(glob: string): string {
  let regex = "";
  let inGroup = false;

  for (let i = 0; i < glob.length; i++) {
    const char = glob[i] ?? "";

    if (char === "*") {
      if (i + 1 < glob.length && glob[i + 1] === "*") {
        if (i + 2 < glob.length && glob[i + 2] === "/") {
          regex += "(?:.*/)?";
          i += 2;
        } else {
          regex += ".*";
          i++;
        }
      } else {
        regex += "[^/]*";
      }
    } else if (char === "?") {
      regex += "[^/]";
    } else if (char === "[") {
      inGroup = true;
      regex += "[";
    } else if (char === "]" && inGroup) {
      inGroup = false;
      regex += "]";
    } else if (char === "/" && !inGroup) {
      regex += "(?:/|$)";
    } else {
      if ("\\^$.|+(){}".includes(char)) {
        regex += "\\";
      }
      regex += char;
    }
  }

  return regex;
}

export function loadIgnoreRules(projectRoot: string): ParsedIgnoreFile[] {
  const ignoreFiles = [".gitignore", ".deplixignore"];
  const results: ParsedIgnoreFile[] = [];

  for (const ignoreFile of ignoreFiles) {
    const fullPath = path.join(projectRoot, ignoreFile);
    try {
      const content = readFileSync(fullPath, "utf8");
      const parsed = parseGitignoreContent(content, fullPath);
      if (parsed.rules.length > 0) {
        results.push(parsed);
      }
    } catch {
      // Ignore missing or unreadable files
    }
  }

  return results;
}

export function createIgnoreMatcher(
  projectRoot: string,
  customIgnoredDirectories: readonly string[] = [],
  customIgnoredFiles: readonly string[] = [],
) {
  const defaultDirRules: IgnoreRule[] = DEFAULT_IGNORED_DIRECTORIES.map((dir) => ({
    pattern: dir,
    isNegation: false,
    isDirectoryOnly: true,
    source: "defaults",
    lineNumber: 0,
  }));

  const defaultFileRules: IgnoreRule[] = DEFAULT_IGNORED_FILES.map((file) => ({
    pattern: file,
    isNegation: false,
    isDirectoryOnly: false,
    source: "defaults",
    lineNumber: 0,
  }));

  const customDirRules: IgnoreRule[] = customIgnoredDirectories.map((dir) => ({
    pattern: dir,
    isNegation: false,
    isDirectoryOnly: true,
    source: "config",
    lineNumber: 0,
  }));

  const customFileRules: IgnoreRule[] = customIgnoredFiles.map((file) => ({
    pattern: file,
    isNegation: false,
    isDirectoryOnly: false,
    source: "config",
    lineNumber: 0,
  }));

  const projectIgnoreFiles = loadIgnoreRules(projectRoot);
  const projectRules = projectIgnoreFiles.flatMap((f) => f.rules);

  const allRules = [
    ...defaultDirRules,
    ...defaultFileRules,
    ...customDirRules,
    ...customFileRules,
    ...projectRules,
  ];

  return function isIgnored(relativePath: string, isDirectory: boolean): boolean {
    let ignored = false;

    for (const rule of allRules) {
      if (matchPattern(rule.pattern, relativePath, isDirectory, rule.isDirectoryOnly)) {
        ignored = !rule.isNegation;
      }
    }

    return ignored;
  };
}

/** Load root project ignore rules for diagnostics without reading through symlinks. */
export async function loadDiagnosticIgnoreMatcher(projectRoot: string) {
  const rules: IgnoreRule[] = [];
  for (const name of [".gitignore", ".deplixignore"]) {
    const target = path.join(projectRoot, name);
    try {
      if (!(await lstat(target)).isFile()) continue;
      const file = await assertWithinProject(projectRoot, target);
      const content = await safeReadText(file, { maxBytes: 64 * 1024 });
      rules.push(...parseGitignoreContent(content, name).rules);
    } catch {
      // Missing, inaccessible, or oversized ignore files cannot supply rules.
    }
  }
  const matchers = rules.flatMap(({ pattern, isDirectoryOnly, isNegation }) => {
    if (pattern.length > 512 || (pattern.match(/[?*]/gu)?.length ?? 0) > 8) return [];
    const anchored = pattern.startsWith("/") || pattern.includes("/");
    try {
      const expression = new RegExp(`^${globToRegex(pattern.replace(/^\//u, ""))}$`, "u");
      return [{ expression, anchored, isDirectoryOnly, isNegation }];
    } catch {
      return [];
    }
  });
  return (relativePath: string, isDirectory: boolean): boolean => {
    let ignored = false;
    for (const rule of matchers) {
      if (rule.isDirectoryOnly && !isDirectory) continue;
      const candidate = rule.anchored ? relativePath : path.posix.basename(relativePath);
      if (rule.expression.test(candidate)) ignored = !rule.isNegation;
    }
    return ignored;
  };
}

export function createDefaultIgnoreMatcher(
  projectRoot: string,
): (relativePath: string, isDirectory: boolean) => boolean {
  return createIgnoreMatcher(projectRoot);
}
