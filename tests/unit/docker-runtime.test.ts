import { describe, expect, it } from "vitest";
import { dockerRuntime } from "../../src/diagnostics/docker-runtime.js";
import type { DockerfileResult } from "../../src/scanner/types/index.js";

function docker(...lines: string[]): DockerfileResult {
  return {
    stages: [],
    parseErrors: [],
    instructions: lines.map((line, index) => {
      const space = line.indexOf(" ");
      return { instruction: line.slice(0, space), value: line.slice(space + 1), line: index + 1 };
    }),
  };
}

describe("Docker runtime evidence for Compose listeners", () => {
  it("keeps build arguments scoped and respects inherited runtime environment priority", () => {
    const parsed = docker(
      "ARG OUTSIDE=4200",
      "FROM node:22 AS base",
      "ARG OUTSIDE",
      "ARG INVALID=text",
      "ENV PORT=4300",
      "ARG PORT=4400",
      "ENV PUBLISHED=${PORT}",
      "ENV OTHER=${OUTSIDE}",
      "FROM base AS child",
      "ENV COPY_OF_PORT=${PUBLISHED}",
      "FROM node:22 AS independent",
      "ENV UNDECLARED=${OUTSIDE}",
    );
    const child = dockerRuntime(parsed, { target: "child", args: { OUTSIDE: "4600" } });
    expect(child?.environment).toEqual(
      new Map([
        ["PORT", 4300],
        ["PUBLISHED", 4300],
        ["OTHER", 4600],
        ["COPY_OF_PORT", 4300],
      ]),
    );
    expect(
      dockerRuntime(parsed, { target: "independent" })?.environment.get("UNDECLARED"),
    ).toBeUndefined();
    expect(dockerRuntime(parsed, { target: 4 })).toBeUndefined();
    expect(dockerRuntime(parsed, { target: "unknown" })).toBeUndefined();
  });

  it("invalidates precise startup evidence after unsupported instructions and path changes", () => {
    const parsed = docker(
      "FROM node:22 AS base",
      "WORKDIR /app",
      "COPY . ./",
      'CMD ["node","app.js"]',
      'ENTRYPOINT ["node"]',
      "FROM base AS child",
      "WORKDIR nested",
      "COPY elsewhere ./",
      "RUN compile",
      "ADD folder .",
      "ONBUILD RUN test",
      "ENV PORT=4100",
      "ENV PORT=value",
      "CMD node app.js",
      "ENTRYPOINT entry.sh",
    );
    const base = dockerRuntime(parsed, { target: "base" });
    expect(base).toMatchObject({
      workdir: "/app",
      copiedRoot: true,
      command: ["node", "app.js"],
      entrypoint: ["node"],
    });
    const child = dockerRuntime(parsed, { target: "child" });
    expect(child).toMatchObject({ copiedRoot: false, entrypoint: ["<unsupported>"] });
    expect(child?.command).toBeUndefined();
    expect(child?.environment.size).toBe(0);
  });

  it("rejects malformed, unbounded, dynamic and duplicate stage declarations", () => {
    expect(
      dockerRuntime({ ...docker("FROM node:22"), parseErrors: ["invalid"] }, {}),
    ).toBeUndefined();
    expect(
      dockerRuntime(docker(...Array.from({ length: 513 }, () => "RUN compile")), {}),
    ).toBeUndefined();
    expect(dockerRuntime(docker("FROM ${IMAGE}"), {})).toBeUndefined();
    expect(
      dockerRuntime(docker("FROM node:22 AS same", "FROM node:22 AS SAME"), {}),
    ).toBeUndefined();
  });
});
