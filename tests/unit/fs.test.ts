import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FilesystemError, InvalidInputError } from "../../src/errors/index.js";
import {
  directoryExists,
  fileExists,
  pathExists,
  safeReadJson,
  safeReadText,
} from "../../src/utils/fs.js";
import { createTempDir, removeTempDir, writeTextFile } from "../helpers/temp.js";

const tempDirs: string[] = [];

async function makeTemp(): Promise<string> {
  const directory = await createTempDir("deplix-fs-");
  tempDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => removeTempDir(directory)));
});

describe("safeReadText", () => {
  it("reads UTF-8 text", async () => {
    const base = await makeTemp();
    const filePath = join(base, "file.txt");
    await writeTextFile(filePath, "hello");

    await expect(safeReadText(filePath)).resolves.toBe("hello");
  });

  it("rejects missing files", async () => {
    const base = await makeTemp();
    await expect(safeReadText(join(base, "missing.txt"))).rejects.toBeInstanceOf(FilesystemError);
  });

  it("rejects directories", async () => {
    const base = await makeTemp();
    await expect(safeReadText(base)).rejects.toBeInstanceOf(FilesystemError);
  });

  it("enforces the maximum file size", async () => {
    const base = await makeTemp();
    const filePath = join(base, "large.txt");
    await writeTextFile(filePath, "0123456789");

    await expect(safeReadText(filePath, { maxBytes: 4 })).rejects.toBeInstanceOf(FilesystemError);
  });

  it("rejects an invalid maxBytes option", async () => {
    const base = await makeTemp();
    const filePath = join(base, "file.txt");
    await writeTextFile(filePath, "hello");

    await expect(safeReadText(filePath, { maxBytes: -1 })).rejects.toBeInstanceOf(
      InvalidInputError,
    );
  });
});

describe("safeReadJson", () => {
  it("parses valid JSON", async () => {
    const base = await makeTemp();
    const filePath = join(base, "data.json");
    await writeTextFile(filePath, '{"name":"deplix","count":2}');

    await expect(safeReadJson(filePath)).resolves.toEqual({ name: "deplix", count: 2 });
  });

  it("rejects invalid JSON", async () => {
    const base = await makeTemp();
    const filePath = join(base, "data.json");
    await writeTextFile(filePath, "{ nope");

    await expect(safeReadJson(filePath)).rejects.toBeInstanceOf(InvalidInputError);
  });

  it("rejects JSON files above the size limit", async () => {
    const base = await makeTemp();
    const filePath = join(base, "data.json");
    await writeTextFile(filePath, '{"value":"long enough"}');

    await expect(safeReadJson(filePath, { maxBytes: 5 })).rejects.toBeInstanceOf(FilesystemError);
  });
});

describe("existence helpers", () => {
  it("detect files, directories and missing paths", async () => {
    const base = await makeTemp();
    const filePath = join(base, "file.txt");
    await writeTextFile(filePath, "content");

    await expect(fileExists(filePath)).resolves.toBe(true);
    await expect(directoryExists(filePath)).resolves.toBe(false);
    await expect(directoryExists(base)).resolves.toBe(true);
    await expect(pathExists(join(base, "missing"))).resolves.toBe(false);
  });
});
