import { createRequire } from "node:module";

export const semver = createRequire(import.meta.url)("semver") as {
  validRange(range: string): string | null;
  intersects(left: string, right: string): boolean;
  satisfies(version: string, range: string): boolean;
  valid(version: string): string | null;
};
