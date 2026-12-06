export interface Fault {
  rule: string;
  file: string;
  why: string;
  severity: "warning" | "error";
  certainty: "potential" | "confirmed";
  application: string | null;
  service: string | null;
  evidence: string[];
  grouping?: string[];
}

export interface Scenario {
  id: string;
  technology: string;
  kind: "healthy" | "broken" | "ambiguous" | "gap";
  split: "development" | "reserved";
  behavior: string;
  files: Record<string, string>;
  compose?: { files: readonly string[]; profiles?: readonly string[] };
  faults: Fault[];
  statuses: Record<string, string>;
  forbidden: string[];
  unsupported: string[];
}

export const corpusVersion = "1.0.0";
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
const pkg = (fields: Record<string, unknown> = {}) => json({ name: "example-app", ...fields });
const compose = (services: Record<string, unknown>) => json({ services });
const base = { "package.json": pkg() };
const errorRules = new Set([
  "APP-001",
  "BUILD-001",
  "DB-001",
  "DEP-002",
  "DEP-004",
  "DOCK-001",
  "DOCK-004",
  "ENV-002",
  "NET-001",
  "PROXY-001",
  "RUN-001",
  "RUN-002",
]);
const fault = (rule: string, file: string, why: string, extra: Partial<Fault> = {}): Fault => ({
  rule,
  file,
  why,
  severity: errorRules.has(rule) ? "error" : "warning",
  certainty: errorRules.has(rule) || rule === "RUN-003" ? "confirmed" : "potential",
  application: "root",
  service: null,
  evidence: [file],
  ...extra,
});
type Pair = {
  id: string;
  technology: string;
  files: Record<string, string>;
  fixed: Record<string, string>;
  expected: Fault;
  healthy: string;
};
const pair = (
  id: string,
  technology: string,
  expected: Fault,
  files: Record<string, string>,
  fixed: Record<string, string>,
  healthy: string,
): Pair => ({ id, technology, files, fixed, expected, healthy });
const workflow = (steps: unknown[]) => json({ jobs: { verify: { steps } } });
const setupNode = (version: string) => ({
  uses: "actions/setup-node@v4",
  with: { "node-version": version },
});
const setupPython = (version: string) => ({
  uses: "actions/setup-python@v5",
  with: { "python-version": version },
});
const startupImage = (command: string) =>
  `FROM node:22\nWORKDIR /app\nCOPY package.json ./\nCMD ["npm", "run", "${command}"]\n`;

// Annotations specify deployment contracts independently of the engine run.
const pairs = [
  pair(
    "manifest-shape",
    "npm",
    fault(
      "APP-001",
      "package.json",
      "npm scripts must be a map of commands, rather than an array.",
    ),
    { "package.json": pkg({ scripts: [] }) },
    { "package.json": pkg({ scripts: { test: "node --test" } }) },
    "npm can select a named test command.",
  ),
  pair(
    "cli-entry",
    "Node CLI",
    fault(
      "APP-002",
      "package.json",
      "The literal start command points to an absent entry and there is no generation step.",
    ),
    { "package.json": pkg({ scripts: { start: "node ./bin.mjs" } }) },
    { "bin.mjs": "console.log('example');" },
    "The literal entry exists in the checkout.",
  ),
  pair(
    "lockfile-selection",
    "Yarn",
    fault(
      "DEP-001",
      "package-lock.json",
      "The same package root has competing Yarn and npm lockfiles.",
    ),
    { "package-lock.json": "{}", "yarn.lock": "# yarn lockfile v1\n" },
    { "yarn.lock": "" },
    "The npm lockfile is the only lockfile in the checkout.",
  ),
  pair(
    "dependency-shape",
    "npm",
    fault("DEP-002", "package.json", "A dependency value must be a string specifier."),
    { "package.json": pkg({ dependencies: { express: 42 } }) },
    { "package.json": pkg({ dependencies: { express: "^5.0.0" } }) },
    "A string range declares Express.",
  ),
  pair(
    "lockfile-drift",
    "npm",
    fault(
      "DEP-003",
      "package-lock.json",
      "The lockfile root declares an older range than the package manifest.",
      { evidence: ["package-lock.json", "package.json"] },
    ),
    {
      "package.json": pkg({ dependencies: { express: "^5.0.0" } }),
      "package-lock.json": json({
        lockfileVersion: 3,
        packages: { "": { dependencies: { express: "^4.0.0" } } },
      }),
    },
    {
      "package-lock.json": json({
        lockfileVersion: 3,
        packages: { "": { dependencies: { express: "^5.0.0" } } },
      }),
    },
    "The two root declarations agree.",
  ),
  pair(
    "local-package",
    "npm",
    fault(
      "DEP-004",
      "package.json",
      "The manifest requires a package directory absent from the workspace.",
    ),
    { "package.json": pkg({ dependencies: { utility: "file:./utility" } }) },
    { "utility/package.json": pkg({ name: "utility" }) },
    "The declared local package exists.",
  ),
  pair(
    "express-import",
    "Express",
    fault(
      "DEP-005",
      "server.mjs",
      "The server imports Express without declaring a package that can supply it.",
      { evidence: ["server.mjs", "package.json"] },
    ),
    { "server.mjs": "import express from 'express';\nexpress().listen(3000);\n" },
    { "package.json": pkg({ dependencies: { express: "^5.0.0" } }) },
    "The runtime dependency belongs to the server manifest.",
  ),
  pair(
    "relative-module",
    "Node CLI",
    fault("DEP-006", "tool.mjs", "Native ESM must resolve the explicit formatter file."),
    { "tool.mjs": "export { format } from './format.mjs';\n" },
    { "format.mjs": "export const format = String;\n" },
    "The ESM file exists at the exact relative path.",
  ),
  pair(
    "workspace-target",
    "pnpm",
    fault(
      "DEP-007",
      "packages/app/package.json",
      "A workspace-only reference cannot resolve a package excluded by workspace membership.",
      {
        application: "packages-app",
        evidence: ["packages/app/package.json", "pnpm-workspace.yaml"],
      },
    ),
    {
      "pnpm-workspace.yaml": "packages: ['packages/*', '!packages/shared']\n",
      "packages/app/package.json": pkg({ name: "app", dependencies: { shared: "workspace:*" } }),
      "packages/shared/package.json": pkg({ name: "shared" }),
    },
    { "pnpm-workspace.yaml": "packages: ['packages/*']\n" },
    "The local shared package is a workspace member.",
  ),
  pair(
    "local-node-pin",
    "Node.js",
    fault(
      "RUN-001",
      ".nvmrc",
      "A patch-exact engine declaration and an exact local version pin disagree.",
    ),
    { "package.json": pkg({ engines: { node: "22.2.0" } }), ".nvmrc": "20.12.1\n" },
    { ".nvmrc": "22.2.0\n" },
    "The project and local version pin agree.",
  ),
  pair(
    "docker-node-pin",
    "Docker",
    fault("RUN-002", "Dockerfile", "Node 18 cannot satisfy the manifest minimum of Node 22.", {
      evidence: ["Dockerfile", "package.json"],
    }),
    { "package.json": pkg({ engines: { node: ">=22" } }), Dockerfile: "FROM node:18-alpine\n" },
    { Dockerfile: "FROM node:22-alpine\n" },
    "The base image satisfies the Node engine.",
  ),
  pair(
    "ci-node-pin",
    "GitHub Actions",
    fault(
      "RUN-003",
      ".github/workflows/node.yml",
      "The CI installation uses a Node major excluded by the project.",
      { evidence: [".github/workflows/node.yml", "package.json"] },
    ),
    {
      "package.json": pkg({ engines: { node: ">=22" } }),
      ".github/workflows/node.yml": workflow([setupNode("20"), { run: "npm ci" }]),
    },
    { ".github/workflows/node.yml": workflow([setupNode("22"), { run: "npm ci" }]) },
    "CI selects a supported Node release.",
  ),
  pair(
    "multistage-runtime",
    "Docker",
    fault(
      "RUN-004",
      "Dockerfile",
      "The selected final image runs Node 18 although the application needs 22.",
      { evidence: ["Dockerfile", "package.json"] },
    ),
    {
      "package.json": pkg({ engines: { node: ">=22" } }),
      Dockerfile: "FROM node:22 AS build\nFROM node:18 AS runtime\n",
    },
    { Dockerfile: "FROM node:22 AS build\nFROM node:24 AS runtime\n" },
    "Both stages use supported runtime majors.",
  ),
  pair(
    "python-image",
    "Python",
    fault("RUN-005", "Dockerfile", "Python 3.13 is outside the declared application interval.", {
      evidence: ["Dockerfile", "pyproject.toml"],
    }),
    {
      "pyproject.toml": "[project]\nname='api'\nrequires-python='>=3.10,<3.13'\n",
      Dockerfile: "FROM python:3.13-slim\n",
    },
    { Dockerfile: "FROM python:3.12-slim\n" },
    "The runtime image is within the declared Python interval.",
  ),
  pair(
    "python-ci",
    "GitHub Actions",
    fault(
      "RUN-006",
      ".github/workflows/python.yml",
      "The job runs pytest on Python 3.9, below the project minimum.",
      { evidence: [".github/workflows/python.yml", "pyproject.toml"] },
    ),
    {
      "pyproject.toml": "[project]\nname='api'\nrequires-python='>=3.10'\n",
      ".github/workflows/python.yml": workflow([setupPython("3.9"), { run: "python -m pytest" }]),
    },
    {
      ".github/workflows/python.yml": workflow([setupPython("3.11"), { run: "python -m pytest" }]),
    },
    "The Python test runtime satisfies the declared minimum.",
  ),
  pair(
    "env-template",
    "Node.js",
    fault(
      "ENV-001",
      "src/app.js",
      "The application references an omitted local template key. Hosted provisioning is unknown.",
    ),
    {
      "src/app.js": "export const address = process.env.BIND_ADDRESS;\n",
      ".env.example": "PORT=3000\n",
    },
    { ".env.example": "PORT=3000\nBIND_ADDRESS=\n" },
    "The template documents the name without asserting deployment availability.",
  ),
  pair(
    "required-env-file",
    "Compose",
    fault("ENV-002", "compose.yaml", "Compose explicitly requires a missing file.", {
      service: "api",
    }),
    {
      "compose.yaml": compose({
        api: { image: "alpine", env_file: [{ path: "runtime.env", required: true }] },
      }),
    },
    { "runtime.env": "PORT=3000\n" },
    "The required file exists.",
  ),
  pair(
    "compose-env-name",
    "Compose",
    fault(
      "ENV-003",
      "entry.mjs",
      "The startup guard requires SERVICE_TOKEN, while Compose injects SERVICETOKEN.",
      { service: "api", evidence: ["entry.mjs", "compose.yaml", "Dockerfile"] },
    ),
    {
      Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
      "entry.mjs": "if (!process.env.SERVICE_TOKEN) throw new Error('missing setting');\n",
      "compose.yaml": compose({
        api: { build: ".", command: ["node", "./entry.mjs"], environment: { SERVICETOKEN: "" } },
      }),
    },
    {
      "compose.yaml": compose({
        api: {
          build: ".",
          command: ["node", "./entry.mjs"],
          environment: { SERVICE_TOKEN: "synthetic-fixture-value" },
        },
      }),
    },
    "The service supplies a synthetic value under the guarded name.",
  ),
  pair(
    "typescript-reference",
    "TypeScript",
    fault("BUILD-001", "tsconfig.json", "A referenced TypeScript project is absent."),
    { "tsconfig.json": json({ references: [{ path: "./shared" }] }) },
    { "shared/tsconfig.json": "{}" },
    "The referenced configuration exists.",
  ),
  pair(
    "typescript-artifact",
    "TypeScript",
    fault(
      "BUILD-002",
      "package.json",
      "The plain compiler writes dist but startup expects a file under deploy.",
      { evidence: ["package.json", "tsconfig.json"] },
    ),
    {
      "package.json": pkg({ scripts: { build: "tsc", start: "node ./deploy/main.js" } }),
      "tsconfig.json": json({ compilerOptions: { outDir: "dist" } }),
    },
    { "package.json": pkg({ scripts: { build: "tsc", start: "node ./dist/main.js" } }) },
    "The startup path lies under the generated output directory.",
  ),
  pair(
    "compose-context",
    "Compose",
    fault("DOCK-001", "compose.yaml", "The declared build context directory is absent.", {
      service: "api",
    }),
    { "compose.yaml": compose({ api: { build: "./image" } }) },
    { "image/Dockerfile": "FROM scratch\n" },
    "A local build directory and Dockerfile exist.",
  ),
  pair(
    "compose-service-reference",
    "Compose",
    fault(
      "DOCK-002",
      "compose.yaml",
      "The service dependency is not defined in this Compose file.",
      { service: "api" },
    ),
    { "compose.yaml": compose({ api: { image: "alpine", depends_on: ["cache"] } }) },
    {
      "compose.yaml": compose({
        api: { image: "alpine", depends_on: ["cache"] },
        cache: { image: "redis:7" },
      }),
    },
    "Both ends of the service dependency exist.",
  ),
  pair(
    "docker-start-command",
    "Docker",
    fault(
      "DOCK-003",
      "Dockerfile",
      "The image copies the manifest but launches a script absent from it.",
      { evidence: ["Dockerfile", "package.json"] },
    ),
    { Dockerfile: startupImage("serve") },
    {
      "package.json": pkg({ scripts: { serve: "node server.js" } }),
      "server.js": "console.log('ready');",
    },
    "The image startup command names a declared script.",
  ),
  pair(
    "compose-dockerfile",
    "Compose",
    fault(
      "DOCK-004",
      "compose.yaml",
      "The explicit Dockerfile path is missing inside the existing context.",
      { service: "api" },
    ),
    { "compose.yaml": compose({ api: { build: { context: ".", dockerfile: "Dockerfile.api" } } }) },
    { "Dockerfile.api": "FROM scratch\n" },
    "The addressed Dockerfile exists.",
  ),
  pair(
    "compose-stage",
    "Docker",
    fault(
      "DOCK-005",
      "compose.yaml",
      "The explicit target name is absent among the Dockerfile stage aliases.",
      { service: "api", evidence: ["compose.yaml", "Dockerfile"] },
    ),
    {
      Dockerfile: "FROM alpine AS build\nFROM alpine AS runtime\n",
      "compose.yaml": compose({ api: { build: { context: ".", target: "release" } } }),
    },
    { "compose.yaml": compose({ api: { build: { context: ".", target: "runtime" } } }) },
    "The named runtime stage exists.",
  ),
  pair(
    "port-range",
    "Compose",
    fault("NET-001", "compose.yaml", "Container port 70000 cannot be represented as a TCP port.", {
      service: "api",
    }),
    { "compose.yaml": compose({ api: { image: "alpine", ports: ["8080:70000"] } }) },
    { "compose.yaml": compose({ api: { image: "alpine", ports: ["8080:3000"] } }) },
    "Both port mapping endpoints are valid.",
  ),
  pair(
    "proxy-port-range",
    "Nginx",
    fault("PROXY-001", "nginx.conf", "A proxy destination port outside the TCP range is invalid."),
    { "nginx.conf": "proxy_pass http://api:70000;\n" },
    { "nginx.conf": "proxy_pass http://api:3000;\n" },
    "The literal destination uses a valid TCP port.",
  ),
  pair(
    "proxy-network-port",
    "Nginx",
    fault(
      "PROXY-002",
      "site.conf",
      "The container proxy uses the host publication rather than the container port on the shared network.",
      { service: "api", evidence: ["site.conf", "compose.yaml"] },
    ),
    {
      "compose.yaml": compose({
        edge: { image: "nginx:alpine", volumes: ["./site.conf:/etc/nginx/conf.d/default.conf:ro"] },
        api: { image: "alpine", ports: ["8080:3000"] },
      }),
      "site.conf": "proxy_pass http://api:8080;\n",
    },
    { "site.conf": "proxy_pass http://api:3000;\n" },
    "A container-local proxy uses the service's internal port.",
  ),
  pair(
    "database-readiness",
    "PostgreSQL",
    fault("DB-001", "compose.yaml", "The readiness command cannot connect to TCP port 70000.", {
      service: "db",
    }),
    {
      "compose.yaml": compose({
        db: { image: "postgres:16", healthcheck: { test: ["CMD", "pg_isready", "-p", "70000"] } },
      }),
    },
    {
      "compose.yaml": compose({
        db: { image: "postgres:16", healthcheck: { test: ["CMD", "pg_isready", "-p", "5432"] } },
      }),
    },
    "The database readiness command uses a valid port.",
  ),
  pair(
    "redis-url",
    "Redis",
    fault(
      "DB-002",
      "runtime.env",
      "A container links to Redis by service DNS but uses the host-published port.",
      { service: "api", evidence: ["runtime.env", "compose.yaml"] },
    ),
    {
      "compose.yaml": compose({
        api: { image: "alpine", env_file: "runtime.env" },
        cache: { image: "redis:7", ports: ["16379:6379"] },
      }),
      "runtime.env": "REDIS_URL=redis://cache:16379/0\n",
    },
    { "runtime.env": "REDIS_URL=redis://cache:6379/0\n" },
    "The application uses the Redis container port.",
  ),
  pair(
    "hosting-script",
    "Vercel",
    fault(
      "DEPLOY-001",
      "vercel.json",
      "The selected project manifest has no script named by this build command.",
      { evidence: ["vercel.json", "package.json"] },
    ),
    { "vercel.json": json({ buildCommand: "npm run compile" }) },
    { "package.json": pkg({ scripts: { compile: "tsc" } }) },
    "The manifest declares the deployment command.",
  ),
  pair(
    "hosting-root",
    "Render",
    fault(
      "DEPLOY-002",
      "render.yaml",
      "The deployment base names an absent directory in the checkout.",
    ),
    { "render.yaml": json({ services: [{ name: "example", rootDir: "backend" }] }) },
    { "backend/index.js": "export const version = 1;" },
    "The selected deployment directory exists.",
  ),
  pair(
    "workflow-script",
    "GitHub Actions",
    fault("CI-001", ".github/workflows/release.yml", "The job invokes an undeclared npm script.", {
      evidence: [".github/workflows/release.yml", "package.json"],
    }),
    { ".github/workflows/release.yml": workflow([{ run: "npm run verify" }]) },
    { "package.json": pkg({ scripts: { verify: "node --test" } }) },
    "The requested workflow script is declared.",
  ),
  pair(
    "public-credential-name",
    "Next.js",
    fault(
      "SEC-001",
      "client.js",
      "A public prefix on a credential-shaped name warrants review because clients may receive the value.",
    ),
    {
      "package.json": pkg({ dependencies: { next: "^15.0.0" } }),
      "client.js": "export const token = process.env.NEXT_PUBLIC_API_KEY;\n",
      ".env.example": "NEXT_PUBLIC_API_KEY=\n",
    },
    {
      "client.js": "export const url = process.env.NEXT_PUBLIC_API_URL;\n",
      ".env.example": "NEXT_PUBLIC_API_URL=\n",
    },
    "A public URL is not credential material.",
  ),
  pair(
    "key-marker",
    "Node.js",
    fault(
      "SEC-002",
      "key.js",
      "A private key marker in source warrants inspection even though the provided body is synthetic.",
    ),
    {
      "key.js":
        "export const pem = `\n-----BEGIN PRIVATE KEY-----\n" +
        "A".repeat(64) +
        "\n-----END PRIVATE KEY-----\n`;\n",
    },
    { "key.js": "export const pem = 'PEM provided by deployment';\n" },
    "The source does not contain a private key marker.",
  ),
  pair(
    "privileged-service",
    "Compose",
    fault("SEC-003", "compose.yaml", "The service explicitly opts into broad host privileges.", {
      service: "agent",
    }),
    { "compose.yaml": compose({ agent: { image: "alpine", privileged: true } }) },
    { "compose.yaml": compose({ agent: { image: "alpine", privileged: false } }) },
    "The service does not request privileged mode.",
  ),
] as const;

function pairFixture(item: Pair, healthy: boolean): Record<string, string> {
  const files: Record<string, string> = { ...base, ...item.files };
  if (healthy)
    for (const [file, content] of Object.entries(item.fixed)) {
      if (content === "") delete files[file];
      else files[file] = content;
    }
  return files;
}

const pairedScenarios: Scenario[] = pairs.flatMap((item, index) =>
  [false, true].map((healthy): Scenario => ({
    id: `${item.id}-${healthy ? "healthy" : "fault"}`,
    technology: item.technology,
    kind: healthy ? "healthy" : "broken",
    split: index % 4 === 0 ? "reserved" : "development",
    behavior: healthy ? item.healthy : item.expected.why,
    files: pairFixture(item, healthy),
    faults: healthy ? [] : [item.expected],
    statuses: { [item.expected.rule]: "evaluated" },
    forbidden: healthy ? [item.expected.rule] : [],
    unsupported: [],
  })),
);

// Release bundles combine independent contracts that would coexist in a real checkout.
const bundles = [
  [
    "release-gate",
    "npm",
    [
      "lockfile-selection",
      "local-package",
      "relative-module",
      "compose-stage",
      "proxy-port-range",
      "key-marker",
    ],
  ],
  [
    "service-cutover",
    "Express",
    [
      "express-import",
      "typescript-reference",
      "hosting-root",
      "compose-service-reference",
      "database-readiness",
      "public-credential-name",
    ],
  ],
  [
    "migration-review",
    "Compose",
    [
      "compose-context",
      "required-env-file",
      "compose-dockerfile",
      "port-range",
      "redis-url",
      "proxy-port-range",
    ],
  ],
  [
    "worker-handoff",
    "Node.js",
    [
      "cli-entry",
      "relative-module",
      "ci-node-pin",
      "hosting-script",
      "workflow-script",
      "key-marker",
    ],
  ],
  [
    "workspace-upgrade",
    "pnpm",
    [
      "workspace-target",
      "lockfile-selection",
      "dependency-shape",
      "typescript-reference",
      "compose-dockerfile",
      "proxy-port-range",
    ],
  ],
  [
    "runtime-rollout",
    "Docker",
    [
      "multistage-runtime",
      "ci-node-pin",
      "compose-stage",
      "hosting-root",
      "workflow-script",
      "key-marker",
    ],
  ],
  [
    "local-configuration",
    "Node.js",
    [
      "local-node-pin",
      "env-template",
      "required-env-file",
      "port-range",
      "proxy-port-range",
      "key-marker",
    ],
  ],
  [
    "network-change",
    "Nginx",
    [
      "proxy-network-port",
      "redis-url",
      "database-readiness",
      "compose-service-reference",
      "privileged-service",
      "compose-context",
    ],
  ],
  [
    "python-migration",
    "Python",
    [
      "python-image",
      "python-ci",
      "compose-stage",
      "hosting-root",
      "database-readiness",
      "proxy-port-range",
    ],
  ],
  [
    "deployment-cutover",
    "Vercel",
    [
      "hosting-script",
      "workflow-script",
      "compose-dockerfile",
      "local-package",
      "relative-module",
      "key-marker",
    ],
  ],
  [
    "workspace-build",
    "TypeScript",
    [
      "workspace-target",
      "typescript-artifact",
      "compose-env-name",
      "required-env-file",
      "port-range",
      "proxy-port-range",
    ],
  ],
] as const;

function mergeFixture(files: Record<string, string>, incoming: Record<string, string>) {
  for (const [file, text] of Object.entries(incoming)) {
    if (!files[file] || files[file] === text) files[file] = text;
    else if (file === "package.json") {
      const current = JSON.parse(files[file]) as Record<string, unknown>;
      const other = JSON.parse(text) as Record<string, unknown>;
      const merged = { ...current, ...other };
      for (const key of ["dependencies", "scripts"]) {
        if (current[key] && other[key])
          merged[key] = { ...(current[key] as object), ...(other[key] as object) };
      }
      files[file] = json(merged);
    } else if (file === "compose.yaml") {
      const left = (
        JSON.parse(files[file]) as { services: Record<string, Record<string, unknown>> }
      ).services;
      const right = (JSON.parse(text) as { services: Record<string, Record<string, unknown>> })
        .services;
      for (const [service, config] of Object.entries(right))
        left[service] = { ...left[service], ...config };
      files[file] = compose(left);
    }
    // The first file represents the selected deployment artifact when variants collide.
  }
}

const mixed: Scenario[] = bundles.map(([id, technology, parts], index) => {
  const files: Record<string, string> = { ...base };
  const entries = parts.map((part) => pairs.find((item) => item.id === part)!);
  for (const item of entries) mergeFixture(files, item.files);
  // Use independently named applications for platform-specific checks in mixed rollouts.
  if (id === "service-cutover") {
    mergeFixture(files, {
      "client/package.json": pkg({ name: "client", dependencies: { next: "^15.0.0" } }),
      "client/client.js": files["client.js"]!,
      "client/.env.example": files[".env.example"]!,
    });
    delete files["client.js"];
    delete files[".env.example"];
    files["package.json"] = pkg();
  }
  if (id === "migration-review") {
    const config = JSON.parse(files["compose.yaml"]!) as {
      services: Record<string, Record<string, unknown>>;
    };
    const api = config.services["api"]!;
    config.services["builder"] = { build: api["build"] };
    config.services["api"] = {
      ...api,
      build: "./image",
      env_file: [{ path: "missing.env", required: true }],
    };
    config.services["worker"] = { image: "alpine", env_file: "runtime.env" };
    files["compose.yaml"] = json(config);
  }
  if (id === "network-change") {
    const config = JSON.parse(files["compose.yaml"]!) as {
      services: Record<string, Record<string, unknown>>;
    };
    config.services["worker"] = { image: "alpine", env_file: "runtime.env" };
    delete config.services["api"]?.["env_file"];
    if (config.services["api"]) config.services["api"]["depends_on"] = ["queue"];
    files["compose.yaml"] = json(config);
  }
  if (id === "runtime-rollout") {
    const config = JSON.parse(files["compose.yaml"]!) as {
      services: Record<string, Record<string, unknown>>;
    };
    config.services["web"] = { build: "." };
    files["compose.yaml"] = json(config);
  }
  if (id === "workspace-build") {
    files[".env.example"] = "SERVICE_TOKEN=\n";
    const config = JSON.parse(files["compose.yaml"]!) as {
      services: Record<string, Record<string, unknown>>;
    };
    config.services["worker"] = {
      image: "alpine",
      env_file: [{ path: "runtime.env", required: true }],
    };
    delete config.services["api"]?.["env_file"];
    files["compose.yaml"] = json(config);
  }
  const faults = entries.map(({ expected }) => {
    if (id === "service-cutover" && expected.rule === "SEC-001")
      return {
        ...expected,
        application: "client",
        file: "client/client.js",
        evidence: ["client/client.js"],
      };
    if (id === "migration-review" && expected.rule === "DOCK-004") {
      const config = JSON.parse(files["compose.yaml"]!) as {
        services: Record<string, Record<string, unknown>>;
      };
      config.services["image-builder"] = { build: { context: ".", dockerfile: "Dockerfile.api" } };
      files["compose.yaml"] = json(config);
      return { ...expected, service: "image-builder" };
    }
    if ((id === "migration-review" || id === "network-change") && expected.rule === "DB-002")
      return { ...expected, service: "worker" };
    if (id === "workspace-build" && expected.rule === "ENV-002")
      return { ...expected, service: "worker" };
    if (id === "runtime-rollout" && expected.rule === "RUN-004")
      return {
        ...expected,
        service: "web",
        evidence: ["Dockerfile", "package.json", "compose.yaml"],
      };
    return expected;
  });
  return {
    id,
    technology,
    kind: "broken",
    split: index % 3 === 0 ? "reserved" : "development",
    behavior: faults.map(({ why }) => why).join(" "),
    files,
    faults,
    statuses: Object.fromEntries(faults.map(({ rule }) => [rule, "evaluated"])),
    forbidden: [],
    unsupported: [],
  };
});

const uncertain = (
  id: string,
  technology: string,
  behavior: string,
  files: Record<string, string>,
  forbidden: string[],
  statuses: Record<string, string> = {},
  gap = false,
): Scenario => ({
  id,
  technology,
  behavior,
  kind: gap ? "gap" : "ambiguous",
  split: "reserved",
  files: { ...base, ...files },
  faults: [],
  statuses,
  forbidden,
  unsupported: [behavior],
});

export const corpus: readonly Scenario[] = [
  ...pairedScenarios,
  ...mixed,
  {
    id: "shared-release-script",
    technology: "Vercel",
    kind: "broken",
    split: "reserved",
    behavior: "CI and hosting invoke the same missing release script in the same application.",
    files: {
      ...base,
      "vercel.json": json({ buildCommand: "npm run release" }),
      ".github/workflows/release.yml": workflow([{ run: "npm run release" }]),
    },
    faults: [
      fault(
        "CI-001",
        ".github/workflows/release.yml",
        "One missing manifest script prevents both commands.",
        {
          evidence: [".github/workflows/release.yml", "package.json", "vercel.json"],
          grouping: ["CI-001", "DEPLOY-001"],
        },
      ),
    ],
    statuses: { "CI-001": "evaluated", "DEPLOY-001": "evaluated" },
    forbidden: [],
    unsupported: [],
  },
  uncertain(
    "external-secrets",
    "Node.js",
    "The deployment may inject settings; the local checkout has no declaration evidence.",
    { "main.js": "const value = process.env.DATABASE_URL;" },
    ["ENV-001"],
    { "ENV-001": "unavailable" },
  ),
  uncertain(
    "vite-virtual-module",
    "Vite",
    "The bundler can supply virtual modules outside package resolution.",
    {
      "package.json": pkg({ dependencies: { vite: "^6.0.0" } }),
      "main.js": "import 'virtual:routes';",
    },
    ["DEP-005"],
    { "DEP-005": "unavailable" },
  ),
  uncertain(
    "react-alias",
    "React",
    "A TypeScript path mapping requires non-native resolution.",
    {
      "package.json": pkg({ dependencies: { react: "^19.0.0" } }),
      "tsconfig.json": json({ compilerOptions: { paths: { "ui/*": ["./src/*"] } } }),
      "src/app.tsx": "import 'ui/button';",
      "src/button.tsx": "export const name='button';",
    },
    ["DEP-005"],
    { "DEP-005": "unavailable" },
  ),
  uncertain(
    "conditional-ci",
    "GitHub Actions",
    "A conditional job does not establish which runtime will launch.",
    {
      "package.json": pkg({ engines: { node: ">=22" } }),
      ".github/workflows/node.yml": json({
        jobs: { check: { if: "false", steps: [setupNode("18"), { run: "npm ci" }] } },
      }),
    },
    ["RUN-003"],
  ),
  uncertain(
    "dynamic-stage",
    "Docker",
    "An argument determines the Docker base; target lineage cannot be treated as literal.",
    {
      Dockerfile: "ARG BASE\nFROM ${BASE} AS selected\n",
      "compose.yaml": compose({ api: { build: { context: ".", target: "selected" } } }),
    },
    ["DOCK-005", "RUN-004"],
  ),
  uncertain(
    "optional-env-file",
    "Compose",
    "An optional file and dynamically interpolated paths need no local missing-file finding.",
    {
      "compose.yaml": compose({
        api: {
          image: "alpine",
          env_file: [{ path: "optional.env", required: false }, { path: "${ENV_FILE}" }],
        },
      }),
    },
    ["ENV-002"],
  ),
  uncertain(
    "network-isolation",
    "Nginx",
    "Separate explicit networks do not establish a reachable upstream relationship.",
    {
      "compose.yaml": compose({
        edge: {
          image: "nginx",
          networks: ["edge"],
          volumes: ["./site.conf:/etc/nginx/conf.d/default.conf:ro"],
        },
        api: { image: "alpine", networks: ["api"], ports: ["8080:3000"] },
      }),
      "site.conf": "proxy_pass http://api:8080;\n",
    },
    ["PROXY-002"],
  ),
  uncertain(
    "oversize-source",
    "Node.js",
    "The source inspection limit prevents evaluation of a large candidate.",
    { "large.js": "// " + "x".repeat(66_000) },
    ["SEC-002"],
    { "SEC-002": "unavailable" },
  ),
  uncertain(
    "workspace-ambiguity",
    "Yarn",
    "Duplicate local names cannot be resolved uniquely, but neither target is absent.",
    {
      "package.json": pkg({ workspaces: ["packages/*"] }),
      "packages/one/package.json": pkg({ name: "shared" }),
      "packages/two/package.json": pkg({ name: "shared" }),
      "packages/app/package.json": pkg({ name: "app", dependencies: { shared: "workspace:*" } }),
    },
    ["DEP-007"],
  ),
  uncertain(
    "example-boundary",
    "Node CLI",
    "A broken documentation sample is not part of the root production deployment.",
    { "examples/demo/package.json": pkg({ scripts: [] }) },
    ["APP-001"],
  ),
  uncertain(
    "python-entry-gap",
    "Python",
    "A literal Gunicorn module is absent; Python startup-module validation is outside the supported catalog.",
    {
      "pyproject.toml": "[project]\nname='api'\n",
      Dockerfile: 'FROM python:3.12\nCMD ["gunicorn", "missing:app"]\n',
    },
    [],
    {},
    true,
  ),
  uncertain(
    "exports-gap",
    "Node.js",
    "A workspace package exports only its root, so the declared package subpath cannot resolve.",
    {
      "package.json": pkg({ workspaces: ["packages/*"] }),
      "packages/tool/package.json": pkg({ name: "tool", exports: "./index.js" }),
      "packages/tool/index.js": "export const ok=true;",
      "packages/app/package.json": pkg({ name: "app", dependencies: { tool: "workspace:*" } }),
      "packages/app/main.mjs": "import 'tool/private';",
    },
    [],
    {},
    true,
  ),
];
