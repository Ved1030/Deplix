import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { Deplix } from "../../src/index.js";
import { RuleRegistry, diagnoseWorkspace } from "../../src/diagnostics/index.js";
import { builtinRules } from "../../src/diagnostics/rules.js";
import type { Relationship } from "../../src/diagnostics/relationships.js";
import original from "../../benchmarks/diagnostics/python-worker-v1/ground-truth.json" with { type: "json" };
import closure from "../../benchmarks/diagnostics/python-worker-closure-v1/ground-truth.json" with { type: "json" };

async function inspect(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "deplix-worker-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      const file = join(root, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    const edges: Relationship[] = [];
    const probe = {
      ...builtinRules[0]!,
      id: "ZZ-001",
      applies: () => true,
      evaluate(ctx: Parameters<(typeof builtinRules)[number]["evaluate"]>[0]) {
        for (const kind of [
          "startup-entry",
          "selects-runtime",
          "runtime-dependency",
          "installs-dependencies",
          "invokes-script",
          "environment-provisioning",
          "build-target",
        ] as const)
          edges.push(...ctx.relationships.relationships(kind));
        return [];
      },
    };
    const sdk = await new Deplix({ projectPath: root }).initialize();
    const report = await diagnoseWorkspace(
      sdk.config,
      {},
      new RuleRegistry([...builtinRules, probe]),
    );
    return { report, edges };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
it.each([...original.scenarios, ...closure.scenarios])(
  "matches the frozen worker contract for $id",
  async (row) => {
    const { report } = await inspect(row.files as Record<string, string>);
    expect(report.findings.filter((f) => f.ruleId === "DEP-009")).toHaveLength(row.faults.length);
  },
);
it.each([
  "matching",
  "different",
  "compose override",
  "stage copy",
  "mount",
  "external",
  "ambiguous PATH",
])("checks interpreter installation provenance for %s", async (mode) => {
  const copy = mode === "stage copy";
  const files: Record<string, string> = {
    "package.json": '{"name":"app","scripts":{"start":"node app.mjs"}}',
    "requirements.txt": "Pillow",
    Dockerfile:
      "FROM node AS build\nWORKDIR /app\nCOPY requirements.txt ./\nRUN python3 -m venv /opt/env && /opt/env/bin/python -m pip install -r requirements.txt\n" +
      (copy ? "FROM node\nCOPY --from=build /opt/env /opt/env\nWORKDIR /app\n" : "") +
      'ENV WORKER=/opt/env/bin/python\nCOPY . .\nCMD ["npm","start"]\n',
    "app.mjs": "import './caller.mjs';",
    "settings.mjs": "export const script='worker.py';",
    "reexport.mjs": "export {script as worker} from './settings.mjs';",
    "caller.mjs":
      "import {worker} from './reexport.mjs'; import {spawn} from 'node:child_process'; spawn(" +
      (mode === "different"
        ? "'/different/bin/python'"
        : mode === "ambiguous PATH"
          ? "'python'"
          : "process.env.WORKER") +
      ",[worker]);",
    "worker.py": "from PIL import Image\n",
  };
  if (["compose override", "mount", "external"].includes(mode))
    files["compose.yaml"] = JSON.stringify({
      services: {
        api: {
          build: ".",
          ...(mode === "mount"
            ? { volumes: ["./env:/opt/env"] }
            : mode === "external"
              ? { env_file: "external.env" }
              : { environment: { WORKER: "/alternate/bin/python" } }),
        },
      },
    });
  const { edges } = await inspect(files);
  const links = edges.filter(
    (edge) => edge.kind === "installs-dependencies" && edge.source.kind === "dependency",
  );
  if (mode !== "matching" && !copy) {
    expect(links).toEqual([]);
    return;
  }
  expect(links).toHaveLength(1);
  const distribution = links[0]!;
  expect(distribution.source.file).toBe("worker.py");
  expect(distribution.target?.file).toBe("requirements.txt");
  expect(distribution.state).toBe("resolved");
  const caller = edges.find((e) => e.kind === "invokes-script" && e.source.file === "caller.mjs")!;
  const interpreter = edges.find(
    (e) => e.kind === "selects-runtime" && e.source.id === caller.target?.id,
  )!;
  const worker = edges.find(
    (e) => e.kind === "startup-entry" && e.source.id === interpreter.target?.id,
  )!;
  expect(worker.target?.file).toBe("worker.py");
  expect(worker.target?.owner).toEqual(distribution.source.owner);
  const environment = edges.find(
    (e) => e.kind === "selects-runtime" && e.source.id === interpreter.target?.id,
  )!;
  const install = edges.find(
    (e) => e.kind === "installs-dependencies" && e.source.id === environment.target?.id,
  )!;
  expect(
    edges.some(
      (e) => e.source.id === install.target?.id && e.target?.id === distribution.target?.id,
    ),
  ).toBe(true);
  expect(install.evidence.length).toBeGreaterThan(0);
});

describe("worker constant and interpreter boundaries", () => {
  const base: Record<string, string> = {
    "package.json": '{"name":"worker"}',
    "requirements.txt": "",
    "worker.py": "import PIL\n",
    "render.yaml": JSON.stringify({
      services: [
        {
          startCommand: "node app.cjs",
          installCommand: "pip install --no-deps -r requirements.txt",
        },
      ],
    }),
  };
  it.each([
    ["shorthand", "const exe='python'; const args=['worker.py'];module.exports={exe,args};", true],
    [
      "aliases",
      "const name='python';const exe=name;module.exports={exe,args:['worker.py']};",
      true,
    ],
    ["getter", "module.exports={get exe(){return 'python'},args:['worker.py']};", false],
    ["unknown", "module.exports={exe:process.env.RUNTIME,args:['worker.py']};", false],
    [
      "mutated",
      "const args=['worker.py'];args.unshift('other.py');module.exports={exe:'python',args};",
      false,
    ],
    ["dynamic array", "const args=[process.argv[1]];module.exports={exe:'python',args};", false],
    ["missing export", "module.exports={exe:'python'};", false],
  ] as const)("handles %s CommonJS exports", async (_name, source, expected) => {
    const { report } = await inspect({
      ...base,
      "config.cjs": source,
      "app.cjs":
        "const {spawn:run}=require('child_process');const {exe:bin}=require('./config.cjs');const {args}=require('./config.cjs');run(bin,args);",
    });
    expect(report.findings.some((f) => f.ruleId === "DEP-009")).toBe(expected);
  });
  it.each([
    ["local exports", "const script='worker.py'; export {script};", true],
    ["dynamic module", "export const script=process.argv[1];", false],
    ["cycle", "export {script} from './config.mjs';", false],
    ["unresolved", "export {script} from './missing.mjs';", false],
    ["nonexistent name", "const other='worker.py'; export {other};", false],
  ] as const)("handles %s ESM constants", async (_name, source, expected) => {
    const { report } = await inspect({
      ...base,
      "config.mjs": source,
      "render.yaml": JSON.stringify({
        services: [
          {
            startCommand: "node app.mjs",
            installCommand: "pip install --no-deps -r requirements.txt",
          },
        ],
      }),
      "app.mjs":
        "import {execFileSync as run} from 'child_process';import {script} from './config.mjs';run('python',[script]);",
    });
    expect(report.findings.some((f) => f.ruleId === "DEP-009")).toBe(expected);
  });
  it.each([
    ["explicit interpreter", "/opt/venv/bin/python", "", true],
    ["wrong bin directory", "/opt/venv/lib/python", "", false],
    ["inherited stage", "/opt/venv/bin/python", "FROM build AS final\n", true],
    [
      "PATH selection",
      "python",
      "ENV VIRTUAL_ENV=/opt/venv\nENV PATH=$VIRTUAL_ENV/bin:$PATH\n",
      true,
    ],
    ["unrelated cleanup", "/opt/venv/bin/python", "RUN rm -rf /tmp/cache\n", true],
    ["removed interpreter", "/opt/venv/bin/python", "RUN rm -rf /opt/venv/bin\n", false],
    ["dynamic removal", "/opt/venv/bin/python", "RUN rm -rf $DIR\n", false],
    ["shell entrypoint", "/opt/venv/bin/python", "ENTRYPOINT init\n", false],
  ] as const)("tracks %s across Docker instructions", async (_name, exe, stage, expected) => {
    const { edges } = await inspect({
      "package.json": base["package.json"]!,
      "requirements.txt": "Pillow",
      "worker.py": base["worker.py"]!,
      "app.js":
        "const {spawn}=require('child_process');spawn(" + JSON.stringify(exe) + ",['worker.py']);",
      Dockerfile:
        "FROM node AS build\nWORKDIR /app\nCOPY requirements.txt ./\nRUN python3 -m venv /opt/venv && /opt/venv/bin/pip install -r requirements.txt\n" +
        stage +
        'COPY . .\nCMD ["node","app.js"]\n',
    });
    expect(
      edges.some((e) => e.source.kind === "dependency" && e.target?.file === "requirements.txt"),
    ).toBe(expected);
  });
});

it.each([
  ["recursive", "-r deps.txt", "-r requirements.txt"],
  ["remote", "-r deps.txt", "https://example.invalid/package"],
  ["absent", "-r absent.txt", ""],
  ["marker", "Pillow; sys_platform == 'linux'", ""],
  ["unbounded path", "-r ../../outside.txt", ""],
] as const)("keeps a %s requirements chain incomplete", async (_name, requirements, other) => {
  const { report, edges } = await inspect({
    "package.json": "{}",
    "requirements.txt": requirements,
    "deps.txt": other,
    "worker.py": "import PIL\n",
    "render.yaml": JSON.stringify({
      services: [
        {
          startCommand: "python worker.py",
          installCommand: "pip install --no-deps -r requirements.txt",
        },
      ],
    }),
  });
  expect(
    edges.some((e) => e.source.kind === "dependency" && e.target?.file === "requirements.txt"),
  ).toBe(false);
  expect(report.outcomes.find((o) => o.ruleId === "DEP-009")?.status).toBe("unavailable");
});

it.each([
  ["missing package member", "import pkg.absent\n", { "pkg/__init__.py": "" }],
  ["relative escape", "from .. import absent\n", {}],
  ["dynamic module", "import importlib\nimportlib.import_module(name)\n", {}],
  ["unknown mapping", "import nonexistent_distribution\n", {}],
  ["namespace member", "from namespace import absent\n", { "namespace/other.py": "" }],
  ["ambiguous module", "import pkg\n", { "pkg.py": "import PIL\n", "pkg/__init__.py": "" }],
  ["wildcard", "from anywhere import *\n", {}],
] as const)("defers %s during local traversal", async (_name, source, extra) => {
  const { report } = await inspect({
    "package.json": "{}",
    "requirements.txt": "",
    "worker.py": source,
    "render.yaml": JSON.stringify({
      services: [
        {
          startCommand: "python worker.py",
          installCommand: "pip install --no-deps -r requirements.txt",
        },
      ],
    }),
    ...extra,
  });
  expect(report.outcomes.find((o) => o.ruleId === "DEP-009")?.status).toBe("unavailable");
  expect(report.findings.filter((f) => f.ruleId === "DEP-009")).toHaveLength(0);
});
