import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { Deplix } from "../../src/index.js";
import { diagnoseWorkspace, RuleRegistry } from "../../src/diagnostics/index.js";
import { incompatibleNode } from "../../src/diagnostics/expansion.js";
import { incompatiblePython } from "../../src/diagnostics/python.js";
import { builtinRules } from "../../src/diagnostics/rules.js";

async function fixture(files: Record<string, string>, verify: (sdk: Deplix) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "deplix-diagnostics-"));
  try {
    for (const [name, contents] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), contents);
    }
    const sdk = await new Deplix({ projectPath: root }).initialize();
    await verify(sdk);
    for (const [name, contents] of Object.entries(files)) {
      expect(await readFile(join(root, name), "utf8")).toBe(contents);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("deployment diagnostics", () => {
  it.each([
    [">=3.10,<3.13", "3.13", true],
    [">=3.10,<3.13", "3.12", false],
    ["~=3.11.0", "3.12", true],
    ["==3.12.*", "3.12.8", false],
    [">=3.10,!=3.11.0", "3.11.0", true],
    [">=3.10,!=3.11.0", "3.11", false],
    ["!=3.12.*", "3.12", true],
    ["<=3.10.0", "3.10.1", true],
    [">=3.12rc1", "3.10", false],
  ])("compares Python requirement %s against %s", (requirement, version, expected) => {
    expect(incompatiblePython(requirement, version)).toBe(expected);
  });

  it("correlates a literal Python CI matrix and Docker runtime with the project range", async () => {
    await fixture(
      {
        "pyproject.toml": '[project]\nname="example"\nrequires-python=">=3.10,<3.13"\n',
        Dockerfile: "FROM python:3.13-slim\n",
        ".github/workflows/test.yml": [
          "jobs:",
          "  test:",
          "    strategy:",
          "      matrix:",
          "        python: ['3.12', '3.13', 3.9]",
          "    steps:",
          "      - uses: actions/setup-python@v5",
          "        with:",
          "          python-version: ${{ matrix.python }}",
          "      - run: python -m pytest",
        ].join("\n"),
      },
      async (sdk) => {
        const result = await sdk.diagnose({ category: "runtime" });
        expect(
          result.findings.map(({ ruleId, evidence }) => [
            ruleId,
            evidence[1]?.location?.relativePath,
          ]),
        ).toEqual([
          ["RUN-005", "pyproject.toml"],
          ["RUN-006", "pyproject.toml"],
        ]);
      },
    );
  });

  it("honors pnpm workspace exclusions and explicit Docker stage names", async () => {
    await fixture(
      {
        "package.json": '{"name":"root"}',
        "pnpm-workspace.yaml": "packages: ['packages/*', '!packages/excluded']",
        "packages/app/package.json":
          '{"name":"app","dependencies":{"excluded":"workspace:*","shared":"workspace:*"}}',
        "packages/shared/package.json": '{"name":"shared"}',
        "packages/excluded/package.json": '{"name":"excluded"}',
        Dockerfile: "FROM scratch as final\n",
        "compose.yaml":
          "services:\n  healthy:\n    build: {context: ., target: final}\n  wrong:\n    build: {context: ., target: absent}\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose();
        expect(
          result.findings.map(({ ruleId, service, evidence }) => [
            ruleId,
            service,
            evidence[1]?.location?.relativePath,
          ]),
        ).toEqual([
          ["DEP-007", undefined, "pnpm-workspace.yaml"],
          ["DOCK-005", "wrong", "Dockerfile"],
        ]);
      },
    );
  });
  it("distinguishes literal runtime imports from type imports, builtins, and declared packages", async () => {
    await fixture(
      {
        "package.json": '{"name":"app","dependencies":{"@scope/available":"1.0.0"}}',
        "main.mjs": [
          'import "node:fs";',
          'import "@scope/available/subpath";',
          'import "@scope/absent/subpath";',
          'export { value } from "./absent.mjs";',
          'const loaded = import("missing-dynamic");',
          '// import "comment-only";',
          "const ignored = import(variable);",
        ].join("\n"),
        "types.ts": 'import type { Missing } from "types-only";',
        "aliased/package.json": '{"name":"aliased"}',
        "aliased/tsconfig.json": '{"compilerOptions":{"paths":{"local/*":["./src/*"]}}}',
        "aliased/src/index.ts": 'import "local/tool";',
      },
      async (sdk) => {
        const outcome = await sdk.diagnose({ category: "dependencies" });
        expect(
          outcome.findings
            .map(({ ruleId, location }) => [ruleId, location?.relativePath, location?.line])
            .sort(),
        ).toEqual([
          ["DEP-005", "main.mjs", 3],
          ["DEP-005", "main.mjs", 5],
          ["DEP-006", "main.mjs", 4],
        ]);
      },
    );
  });

  it("links unresolved workspace packages and TypeScript output mismatches", async () => {
    await fixture(
      {
        "package.json": '{"name":"root","workspaces":["packages/*"]}',
        "packages/app/package.json":
          '{"name":"app","dependencies":{"local-lib":"workspace:*","absent-lib":"workspace:^"},"scripts":{"build":"tsc","start":"node ./deploy/main.js"}}',
        "packages/app/tsconfig.json": '{"compilerOptions":{"outDir":"dist"}}',
        "packages/lib/package.json": '{"name":"local-lib"}',
      },
      async (sdk) => {
        expect((await sdk.diagnose()).findings.map(({ ruleId }) => ruleId).sort()).toEqual([
          "BUILD-002",
          "DEP-007",
        ]);
      },
    );
  });

  it("checks selected Docker runtime stages and literal Python minimums", async () => {
    await fixture(
      {
        "package.json": '{"name":"node-app","engines":{"node":">=22"}}',
        Dockerfile: "FROM node:22 AS builder\nFROM node:18 AS old\nFROM node:24 AS current\n",
        "compose.yaml":
          "services:\n  legacy:\n    build: {context: ., target: old}\n  current:\n    build: {context: ., target: current}\n",
        "python/pyproject.toml": '[project]\nname = "python-app"\nrequires-python = ">=3.12"\n',
        "python/Dockerfile": "FROM python:3.10-slim\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ category: "runtime" });
        expect(result.findings).toMatchObject([
          {
            ruleId: "RUN-004",
            service: "legacy",
            evidence: [{}, {}, { location: { relativePath: "compose.yaml" } }],
          },
          { ruleId: "RUN-005", location: { relativePath: "python/Dockerfile" } },
        ]);
      },
    );
  });

  it("links an explicit environment guard to the independently selected Compose service", async () => {
    await fixture(
      {
        "package.json": '{"name":"app"}',
        Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
        "main.mjs":
          'if (!process.env.SERVICE_TOKEN) throw new Error("synthetic-error-canary");\nconst optional = process.env.OPTIONAL_VALUE ?? "fallback";\n',
        "compose.yaml": [
          "services:",
          "  wrong:",
          "    build: .",
          "    command: ['node','./main.mjs']",
          "    environment: {SERVICETOKEN: synthetic-value-canary}",
          "  healthy:",
          "    build: .",
          "    command: ['node','./main.mjs']",
          "    environment: {SERVICE_TOKEN: synthetic-value-canary}",
        ].join("\n"),
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "ENV-003" });
        expect(result.findings).toMatchObject([
          {
            ruleId: "ENV-003",
            service: "wrong",
            location: { relativePath: "main.mjs", line: 1 },
            certainty: "potential",
          },
        ]);
        expect(JSON.stringify(result)).not.toContain("canary");
      },
    );
  });
  it("keeps findings from readable source when a different source exceeds the read limit", async () => {
    await fixture(
      {
        "src/large.js": "//" + "a".repeat(65_536),
        "src/marker.js": "const marker = `\n-----BEGIN PRIVATE KEY-----\n`;",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "SEC-002" });
        expect(result.status).toBe("partial");
        expect(result.findings).toMatchObject([
          { ruleId: "SEC-002", location: { relativePath: "src/marker.js" } },
        ]);
        expect(result.outcomes.find(({ ruleId }) => ruleId === "SEC-002")).toMatchObject({
          status: "unavailable",
          reasonCode: "read-limit",
        });
        expect(result.statistics).toMatchObject({
          selected: 1,
          applicable: 1,
          unavailable: 1,
          evaluated: 0,
        });
        const controller = new AbortController();
        controller.abort();
        const cancelled = await sdk.diagnose({ rule: "SEC-002", signal: controller.signal });
        expect(cancelled.statistics).toMatchObject({ selected: 1, applicable: 1, cancelled: 1 });
      },
    );
  });
  it("does not borrow environment declarations from another application", async () => {
    await fixture(
      {
        "package.json": '{"name":"root","workspaces":["apps/*"]}',
        "apps/frontend/package.json": '{"name":"frontend"}',
        "apps/frontend/.env.example": "SHARED_NAME=\n",
        "apps/frontend/index.js": "const value = process.env.SHARED_NAME;",
        "apps/backend/package.json": '{"name":"backend"}',
        "apps/backend/.env.example": "OTHER_NAME=\n",
        "apps/backend/index.js": "const value = process.env.SHARED_NAME;",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "ENV-001" });
        expect(report.findings).toMatchObject([
          { certainty: "potential", location: { relativePath: "apps/backend/index.js" } },
        ]);
        expect((await sdk.diagnose({ rule: "ENV-001", app: "frontend" })).findings).toEqual([]);
      },
    );
  });
  it("checks declared hosting bases while leaving dynamic and existing application roots alone", async () => {
    await fixture(
      {
        "render.yaml":
          "services:\n  - name: missing\n    rootDir: missing\n  - name: healthy\n    rootDir: healthy\n",
        "netlify.toml": '[build]\nbase = "${APPLICATION_ROOT}"\n',
        "healthy/package.json": '{"name":"healthy"}',
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DEPLOY-002" });
        expect(result.findings).toMatchObject([
          {
            ruleId: "DEPLOY-002",
            scope: "deployment",
            certainty: "potential",
            location: { relativePath: "render.yaml" },
          },
        ]);
      },
    );
  });
  it.each([
    [">=18 <20 || >=22", "20", true],
    [">=18 <20 || >=22", "22.1", false],
    [">22.4.0 <23", "22", false],
    ["22.x", "20.0.0", true],
    ["~22.4.0", "22.5", true],
    ["^0.2.3", "0.3.0", true],
    [">=22.0.0-rc.1", "22.0.0-rc.2", false],
    [">=22", "22.0.0-rc.2", true],
    [">=22", "lts/*", false],
    ["not a version", "18", false],
  ])("compares npm engine %s with literal Node selection %s", (engine, version, incompatible) => {
    expect(incompatibleNode(engine, version)).toBe(incompatible);
  });

  it("checks literal startup entries and Dockerfiles while leaving generated and remote inputs unresolved", async () => {
    await fixture(
      {
        "package.json": '{"name":"root","scripts":{"start":"node ./ghost.js"}}',
        "packages/compiled/package.json":
          '{"name":"compiled","scripts":{"build":"tsc","start":"node ./dist/index.js"}}',
        "compose.yaml": [
          "services:",
          "  broken:",
          "    build: {context: ., dockerfile: Missing.dockerfile}",
          "  healthy:",
          "    build: {context: ., dockerfile: Dockerfile}",
          "  dynamic:",
          "    build: {context: https://example.invalid/source, dockerfile: Missing.dockerfile}",
        ].join("\n"),
        Dockerfile: "FROM scratch\n",
      },
      async (sdk) => {
        const findings = (await sdk.diagnose()).findings;
        expect(findings.map(({ ruleId, certainty }) => [ruleId, certainty])).toEqual([
          ["DOCK-004", "confirmed"],
          ["APP-002", "potential"],
        ]);
      },
    );
  });
  it("respects root ignores and separates synthetic scopes without blocking direct fixture diagnosis", async () => {
    await fixture(
      {
        ".gitignore": "/review/\n",
        ".deplixignore": "/local-fixtures/\n",
        "package.json": '{"name":"production"}',
        "review/package.json": '{"name":"ignored","scripts":[]}',
        "local-fixtures/package.json": '{"name":"ignored-locally","scripts":[]}',
        "tests/example.test.ts": "console.log(process.env.NEXT_PUBLIC_API_KEY);",
        "tests/fixtures/broken/package.json": '{"name":"broken","scripts":[]}',
        "tests/credentials.test.ts":
          "const marker = `\n-----BEGIN PRIVATE KEY-----\n" +
          "Q".repeat(48) +
          "\n-----END PRIVATE KEY-----\n`;",
      },
      async (sdk) => {
        const report = await sdk.diagnose();
        expect(report.findings).toMatchObject([{ ruleId: "SEC-002", scope: "test" }]);
        expect(JSON.stringify(report)).not.toContain("Q".repeat(48));
        const all = await sdk.diagnose({ scope: "all" });
        expect(all.findings.map(({ ruleId, scope }) => [ruleId, scope])).toEqual([
          ["APP-001", "fixture"],
          ["SEC-001", "test"],
          ["SEC-002", "test"],
        ]);
        const scoped = await sdk.diagnose({
          workspace: join(sdk.config.projectPath, "tests/fixtures/broken"),
        });
        expect(scoped.findings).toMatchObject([{ ruleId: "APP-001", scope: "workspace" }]);
        expect(report.statistics.skipped).toBe(
          (report.statistics.excluded ?? 0) +
            (report.statistics.notApplicable ?? 0) +
            (report.statistics.scopeExcluded ?? 0),
        );
        expect(report.outcomes).toHaveLength(report.statistics.registered);
      },
    );
  });

  it("uses explicitly deployed examples and rejects invalid diagnostic scope selectors", async () => {
    await fixture(
      {
        "package.json": '{"name":"root"}',
        "compose.yaml": "services:\n  demo:\n    build: ./examples/demo\n",
        "examples/demo/package.json": '{"name":"demo","scripts":[]}',
        "examples/other/package.json": '{"name":"other","scripts":[]}',
      },
      async (sdk) => {
        expect((await sdk.diagnose()).findings).toMatchObject([
          { ruleId: "APP-001", scope: "deployment" },
        ]);
        await expect(sdk.diagnose({ scope: "invalid" as "all" })).rejects.toThrow(
          "Unknown diagnostic scope",
        );
      },
    );
  });

  it("correlates mounted proxy topology and skips external and isolated targets", async () => {
    await fixture(
      {
        "compose.yaml": [
          "services:",
          "  proxy:",
          "    image: nginx:alpine",
          "    networks: [frontend]",
          "    volumes: ['./routing.conf:/etc/nginx/conf.d/default.conf:ro']",
          "  api:",
          "    networks: [frontend]",
          "    ports: ['8080:3000']",
          "  isolated:",
          "    networks: [backend]",
          "    ports: ['8080:4000']",
          "networks: {frontend: {}, backend: {}}",
        ].join("\n"),
        "routing.conf":
          "proxy_pass http://api:8080;\nproxy_pass http://api:3000;\nproxy_pass http://external:8080;\nproxy_pass http://isolated:8080;\n",
        "nginx.conf": "proxy_pass http://api:8080;\n",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "PROXY-002" });
        expect(report.findings).toMatchObject([
          {
            ruleId: "PROXY-002",
            service: "api",
            certainty: "potential",
            evidence: [
              { kind: "direct", location: { relativePath: "routing.conf", line: 1 } },
              { kind: "correlated", location: { relativePath: "compose.yaml" } },
            ],
          },
        ]);
      },
    );
  });

  it("detects required missing Compose files and local dependencies while excluding optional and external paths", async () => {
    await fixture(
      {
        "package.json":
          '{"name":"root","dependencies":{"missing":"file:./ghost","present":"file:./local","external":"file:../other"}}',
        "local/package.json": '{"name":"local"}',
        "compose.yaml":
          "services:\n  app:\n    env_file:\n      - missing.env\n      - path: optional.env\n        required: false\n      - present.env\n",
        "present.env": "TOKEN=synthetic-canary",
      },
      async (sdk) => {
        const report = await sdk.diagnose();
        expect(report.findings.map(({ ruleId }) => ruleId)).toEqual(["DEP-004", "ENV-002"]);
        expect(JSON.stringify(report)).not.toContain("synthetic-canary");
      },
    );
  });

  it("correlates a literal internal database URL with the published Compose port", async () => {
    await fixture(
      {
        "compose.yaml": [
          "services:",
          "  app:",
          "    env_file: app.env",
          "  healthy:",
          "    env_file: healthy.env",
          "  external:",
          "    env_file: external.env",
          "  db:",
          "    image: postgres:16",
          "    ports: ['15432:5432']",
        ].join("\n"),
        "app.env": "DATABASE_URL=postgres://user:synthetic-canary@db:15432/sample\n",
        "healthy.env": "DATABASE_URL=postgres://db:5432/sample\n",
        "external.env": "DATABASE_URL=postgres://remote:15432/sample\n",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-002" });
        expect(report.findings).toMatchObject([
          {
            service: "app",
            evidence: [
              { location: { relativePath: "app.env" } },
              { location: { relativePath: "compose.yaml" } },
            ],
          },
        ]);
        expect(JSON.stringify(report)).not.toContain("synthetic-canary");
      },
    );
  });

  it("reports explicit Compose privilege and lockfile drift without exposing specification values", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture","dependencies":{"demo":"1.2.3-secret-canary"}}',
        "package-lock.json":
          '{"lockfileVersion":3,"packages":{"":{"dependencies":{"demo":"1.0.0"}}}}',
        "compose.yaml": [
          "services:",
          "  risky:",
          "    privileged: true",
          "    volumes: ['/var/run/docker.sock:/socket:ro', {type: bind, source: /run/docker.sock, target: /alternate}]",
          "  safe:",
          "    privileged: false",
          "    volumes: ['data:/app/data']",
        ].join("\n"),
      },
      async (sdk) => {
        const report = await sdk.diagnose();
        expect(report.findings.map(({ ruleId }) => ruleId)).toEqual([
          "DEP-003",
          "SEC-003",
          "SEC-003",
        ]);
        expect(
          report.findings.filter(({ service }) => service).map(({ service }) => service),
        ).toEqual(["risky", "risky"]);
        expect(JSON.stringify(report)).not.toContain("secret-canary");
      },
    );
  });

  it("correlates literal Docker and CI evidence with the corresponding npm manifest", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture","engines":{"node":">=22"}}',
        Dockerfile:
          'FROM node:18-alpine\nWORKDIR /app\nCOPY package.json ./\nCMD ["npm", "run", "serve"]\n',
        "vercel.json": '{"buildCommand":"npm run serve"}',
        ".github/workflows/build.yml": [
          "jobs:",
          "  build:",
          "    strategy:",
          "      matrix:",
          "        node: [18, 22]",
          "    steps:",
          "      - uses: actions/setup-node@v4",
          "        with:",
          "          node-version: ${{ matrix.node }}",
          "      - run: npm ci",
        ].join("\n"),
      },
      async (sdk) => {
        const result = await sdk.diagnose();
        expect(result.findings.map(({ ruleId }) => ruleId)).toEqual(["RUN-002", "DEPLOY-001"]);
        expect(result.findings[0]?.correlation?.sourceRuleIds).toEqual(["RUN-002", "RUN-003"]);
        const grouped = result.findings.find(({ ruleId }) => ruleId === "DEPLOY-001");
        expect(grouped?.correlation?.sourceRuleIds).toEqual(["DEPLOY-001", "DOCK-003"]);
        expect(grouped?.evidence.map(({ location }) => location?.relativePath)).toEqual([
          "vercel.json",
          "package.json",
          "Dockerfile",
        ]);
        expect((await sdk.diagnose({ rule: "DOCK-003" })).findings).toHaveLength(1);
        expect((await sdk.diagnose()).findings).toEqual(result.findings);
      },
    );
  });

  it("keeps unrelated runtime scopes and unsupported versions out of the findings", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture","engines":{"node":"^22.1.0"}}',
        Dockerfile:
          'FROM node:22-alpine\nWORKDIR /app\nCOPY package.json ./\nCMD ["npm", "start"]\n',
        "production/Dockerfile": "FROM node:18\n",
        ".github/workflows/build.yml":
          "jobs:\n  conditional:\n    if: false\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 18\n      - run: npm ci\n",
      },
      async (sdk) => {
        expect((await sdk.diagnose({ category: "runtime" })).findings).toEqual([]);
      },
    );
  });

  it("finds supported static problems with stable IDs and redacts source evidence", async () => {
    const canary = "synthetic-phase-four-canary";
    await fixture(
      {
        "package.json":
          '{"name":"fixture","scripts":[],"dependencies":{"bad":42},"engines":{"node":"20.0.0"}}',
        "package-lock.json": "{}",
        "yarn.lock": "",
        ".nvmrc": "22.0.0",
        "tsconfig.json": '{"references":[{"path":"./missing"}]}',
        ".env.example": "PORT=3000\n",
        "src/index.ts":
          "console.log(process.env.NEXT_PUBLIC_API_KEY);\nconst marker = `\n-----BEGIN PRIVATE KEY-----\n" +
          canary +
          "\n`;\n",
        "compose.yaml":
          "services:\n  api:\n    build: ./missing\n    depends_on: [absent]\n    ports: ['8080:90000']\n  db:\n    image: postgres:16\n    healthcheck:\n      test: ['CMD', 'pg_isready', '-p', '90000']\n",
        "nginx.conf": "proxy_pass http://upstream:90000;\n",
        "vercel.json": '{"buildCommand":"npm run absent"}',
        ".github/workflows/build.yml": "jobs:\n  build:\n    steps:\n      - run: npm run absent\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose();
        expect(result.findings.map(({ ruleId }) => ruleId).sort()).toEqual([
          "APP-001",
          "BUILD-001",
          "CI-001",
          "DB-001",
          "DEP-001",
          "DEP-002",
          "DOCK-001",
          "DOCK-002",
          "ENV-001",
          "NET-001",
          "PROXY-001",
          "RUN-001",
          "SEC-001",
          "SEC-002",
        ]);
        expect(
          result.findings.find(({ ruleId }) => ruleId === "CI-001")?.correlation?.sourceRuleIds,
        ).toEqual(["CI-001", "DEPLOY-001"]);
        expect(result.findings.every((finding) => finding.evidence.length > 0)).toBe(true);
        expect(JSON.stringify(result)).not.toContain(canary);
        expect((await sdk.diagnose()).findings).toEqual(result.findings);
        expect((await sdk.diagnose({ rule: "net-001" })).findings).toHaveLength(1);
        expect(
          (await sdk.diagnose({ category: "security", excludeRules: ["SEC-001"] })).findings,
        ).toMatchObject([{ ruleId: "SEC-002", certainty: "potential" }]);
        expect((await sdk.diagnose({ severity: "critical" })).findings).toEqual([]);
      },
    );
  });

  it("avoids findings for valid, dynamic and absent configurations", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture","scripts":{"build":"tsc"},"engines":{"node":">=20"}}',
        ".nvmrc": "22.0.0",
        "tsconfig.json": '{"references":[{"path":"../outside"},{"path":"./present"}]}',
        "present/tsconfig.json": "{}",
        "compose.yaml":
          "services:\n  api:\n    build: ${CONTEXT}\n    ports: ['8080:8080', '${PORT}:80']\n  db:\n    image: postgres:16\n    healthcheck:\n      test: ['CMD', 'pg_isready', '-p', '5432']\n",
        "nginx.conf": "proxy_pass http://upstream:8080;\n",
        "vercel.json": '{"buildCommand":"npm run build"}',
        ".github/workflows/build.yml": "jobs:\n  build:\n    steps:\n      - run: npm run build\n",
      },
      async (sdk) => {
        expect((await sdk.diagnose()).findings).toEqual([]);
        await expect(sdk.diagnose({ app: "unknown" })).rejects.toThrow("exactly one");
        await expect(sdk.diagnose({ rule: "unknown" })).rejects.toThrow("Unknown");
        await expect(sdk.diagnose({ category: "unknown" })).rejects.toThrow("Unknown");
        await expect(sdk.diagnose({ severity: "unknown" })).rejects.toThrow("Unknown");
      },
    );
  });

  it("isolates rule failures, reports unavailable evidence and handles cancellation", async () => {
    const base = builtinRules.find(({ id }) => id === "SEC-001")!;
    const failing = {
      ...base,
      evaluate: () => {
        throw new Error("canary");
      },
    };
    const unavailable = { ...base, id: "SEC-999", evaluate: () => undefined };
    expect(() => new RuleRegistry([base, base])).toThrow("Duplicate");
    await fixture({}, async (sdk) => {
      const report = await diagnoseWorkspace(
        sdk.config,
        {},
        new RuleRegistry([failing, unavailable]),
      );
      expect(report.status).toBe("partial");
      expect(report.outcomes.map(({ status }) => status)).toEqual(["failed", "unavailable"]);
      expect(JSON.stringify(report)).not.toContain("canary");
      const controller = new AbortController();
      expect(
        await sdk.diagnose({
          signal: controller.signal,
          progress: ({ phase }) => {
            if (phase === "rules") controller.abort();
          },
        }),
      ).toMatchObject({ status: "cancelled" });
      expect(await sdk.diagnose({ signal: controller.signal })).toMatchObject({
        status: "cancelled",
      });
    });
  });

  it("distinguishes literal ports from mysqladmin password flags and npm's default start", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture"}',
        "server.js": "",
        "vercel.json": '{"buildCommand":"npm start"}',
        "compose.yaml": [
          "services:",
          "  mysql:",
          "    image: mysql:8",
          "    healthcheck:",
          "      test: ['CMD', 'mysqladmin', '-p', '99999']",
          "  mongo:",
          "    image: mongo:7",
          "    healthcheck:",
          "      test: ['CMD', 'mongosh', '--port=99999']",
          "  redis:",
          "    image: redis:7",
          "    healthcheck:",
          "      test: ['CMD-SHELL', 'redis-cli -p 99999 ping']",
          "  api:",
          "    ports: [99999, {target: 80, published: '99999'}]",
        ].join("\n"),
      },
      async (sdk) => {
        const report = await sdk.diagnose();
        expect(report.findings.map(({ ruleId, service }) => [ruleId, service]).sort()).toEqual([
          ["DB-001", "mongo"],
          ["DB-001", "redis"],
          ["NET-001", "api"],
          ["NET-001", "api"],
        ]);
      },
    );
  });
});
