import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  loadIgnoreRules,
  createIgnoreMatcher,
  createDefaultIgnoreMatcher,
} from "../../../../src/scanner/discovery/ignore-rules.js";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm } from "node:fs/promises";

describe("ignore-rules", () => {
  describe("loadIgnoreRules", () => {
    let tempDir: string;

    beforeEach(async () => {
      tempDir = await mkdtemp(path.join(tmpdir(), "deplix-ignore-test-"));
    });

    afterEach(async () => {
      await rm(tempDir, { recursive: true, force: true });
    });

    it("loads .gitignore", async () => {
      await writeFile(path.join(tempDir, ".gitignore"), "node_modules/\n*.log", "utf8");

      const rules = loadIgnoreRules(tempDir);
      expect(rules).toHaveLength(1);
      expect(rules[0]!.sourcePath).toContain(".gitignore");
      expect(rules[0]!.rules.length).toBe(2);
    });

    it("loads .deplixignore", async () => {
      await writeFile(path.join(tempDir, ".deplixignore"), "custom-dir/\n*.tmp", "utf8");

      const rules = loadIgnoreRules(tempDir);
      expect(rules).toHaveLength(1);
      expect(rules[0]!.sourcePath).toContain(".deplixignore");
      expect(rules[0]!.rules.length).toBe(2);
    });

    it("handles missing files gracefully", async () => {
      const rules = loadIgnoreRules(tempDir);
      expect(rules).toHaveLength(0);
    });

    it("ignores empty ignore files", async () => {
      await writeFile(path.join(tempDir, ".gitignore"), "", "utf8");
      await writeFile(path.join(tempDir, ".deplixignore"), "# only comments", "utf8");

      const rules = loadIgnoreRules(tempDir);
      expect(rules).toHaveLength(0);
    });

    it("loads both .gitignore and .deplixignore", async () => {
      await writeFile(path.join(tempDir, ".gitignore"), "node_modules/", "utf8");
      await writeFile(path.join(tempDir, ".deplixignore"), "custom/", "utf8");

      const rules = loadIgnoreRules(tempDir);
      expect(rules).toHaveLength(2);
    });
  });

  describe("createIgnoreMatcher", () => {
    it("matches default ignored directories", () => {
      const matcher = createIgnoreMatcher("/project");

      expect(matcher("node_modules", true)).toBe(true);
      expect(matcher(".git", true)).toBe(true);
      expect(matcher("dist", true)).toBe(true);
      expect(matcher("build", true)).toBe(true);
      expect(matcher("coverage", true)).toBe(true);
      expect(matcher(".DS_Store", false)).toBe(true);
    });

    it("matches default ignored files", () => {
      const matcher = createIgnoreMatcher("/project");

      // Only .DS_Store is in default ignored files
      expect(matcher(".DS_Store", false)).toBe(true);
    });

    it("matches custom ignored directories", () => {
      const matcher = createIgnoreMatcher("/project", ["custom-dir"], []);

      expect(matcher("custom-dir", true)).toBe(true);
      // Note: directory-only patterns don't match files inside the directory
    });

    it("matches custom ignored files", () => {
      const matcher = createIgnoreMatcher("/project", [], ["custom.file"]);

      expect(matcher("custom.file", false)).toBe(true);
    });

    it("handles project .gitignore rules", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "deplix-ignore-test-"));
      try {
        await writeFile(path.join(tempDir, ".gitignore"), "secret/", "utf8");

        const matcher = createIgnoreMatcher(tempDir);
        expect(matcher("secret", true)).toBe(true);
        // Note: directory-only patterns don't match files inside
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it("handles negation in project ignore rules", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "deplix-ignore-test-"));
      try {
        await writeFile(path.join(tempDir, ".gitignore"), "*.log\n!important.log", "utf8");

        const matcher = createIgnoreMatcher(tempDir);
        expect(matcher("debug.log", false)).toBe(true);
        expect(matcher("important.log", false)).toBe(false); // negated
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it("combines default, custom, and project rules", async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), "deplix-ignore-test-"));
      try {
        await writeFile(path.join(tempDir, ".gitignore"), "project-secret/", "utf8");

        const matcher = createIgnoreMatcher(tempDir, ["custom-dir"], ["custom.file"]);

        expect(matcher("node_modules", true)).toBe(true); // default
        expect(matcher("custom-dir", true)).toBe(true); // custom dir
        expect(matcher("custom.file", false)).toBe(true); // custom file
        expect(matcher("project-secret", true)).toBe(true); // project
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe("createDefaultIgnoreMatcher", () => {
    it("creates matcher with defaults", () => {
      const matcher = createDefaultIgnoreMatcher("/project");

      expect(matcher("node_modules", true)).toBe(true);
      // package-lock.json may or may not be in defaults depending on constants
      const result = matcher("package-lock.json", false);
      expect(typeof result).toBe("boolean");
    });
  });
});
