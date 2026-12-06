import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { Deplix } from "../../src/index.js";
import { diagnoseWorkspace, RuleRegistry } from "../../src/diagnostics/index.js";
import { incompatibleNode } from "../../src/diagnostics/expansion.js";
import { incompatiblePython } from "../../src/diagnostics/python.js";
import { scriptInvocation, stageSelection } from "../../src/diagnostics/resolution.js";
import { builtinRules } from "../../src/diagnostics/rules.js";
import { evaluate } from "../../benchmarks/diagnostics/evaluator.js";
import type { Scenario } from "../../benchmarks/diagnostics/corpus.js";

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

const sourceAnnotations = JSON.parse(
  await readFile(
    new URL("../../benchmarks/diagnostics/source-v1/ground-truth.json", import.meta.url),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("annotated source and dependency cases", () => {
  it.each(sourceAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose();
      const result = evaluate(scenario, report);
      expect(result.falsePositives).toEqual([]);
      expect(result.falseNegatives).toEqual([]);
      expect(result.exact).toBe(true);
    });
  });
});

const environmentAnnotations = JSON.parse(
  await readFile(
    new URL("../../benchmarks/diagnostics/environment-v1/ground-truth.json", import.meta.url),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("annotated environment provenance", () => {
  it.each(environmentAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose();
      const result = evaluate(scenario, report);
      expect(result.falsePositives).toEqual([]);
      expect(result.falseNegatives).toEqual([]);
      expect(result.exact).toBe(true);
      expect(JSON.stringify(report)).not.toContain("synthetic-env-canary");
    });
  });

  it("distinguishes framework production values, placeholders and examples", async () => {
    await fixture(
      {
        "package.json": '{"dependencies":{"next":"^15"}}',
        "app.js": "process.env.MODEL_PORT; process.env.CI_TOKEN; process.env.ILLUSTRATED_REGION;",
        ".env": "MODEL_PORT=example-canary\n",
        ".env.production": "MODEL_PORT=1234\nCI_TOKEN=${HOST_TOKEN}\n",
        ".env.production.local": "MODEL_PORT=2222\n",
        ".env.example": "ILLUSTRATED_REGION=canary-placeholder\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "ENV-001" });
        expect(result.findings).toEqual([]);
        expect(result.outcomes.find(({ ruleId }) => ruleId === "ENV-001")).toMatchObject({
          status: "unavailable",
          environmentResolution: { references: 3, supplied: 1, declared: 1, external: 1 },
        });
        expect(JSON.stringify(result)).not.toMatch(/example-canary|canary-placeholder|2222/);
      },
    );
  });

  it("keeps build arguments and shell interpolation separate from runtime service variables", async () => {
    await fixture(
      {
        "package.json": '{"type":"module"}',
        Dockerfile: "FROM node:22\nARG SERVICE_TOKEN\nWORKDIR /code\nCOPY . ./\n",
        "main.mjs": 'if (!process.env.SERVICE_TOKEN) throw new Error("stop");',
        ".env": "SERVICE_TOKEN=synthetic-env-canary\n",
        "compose.yaml": JSON.stringify({
          services: {
            active: {
              build: { context: ".", args: { SERVICE_TOKEN: "${SERVICE_TOKEN}" } },
              command: ["node", "./main.mjs"],
              environment: { SERVICE_TOKEN: "" },
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ category: "environment" });
        expect(report.findings).toMatchObject([
          {
            ruleId: "ENV-001",
            certainty: "potential",
            evidence: [{}, { location: { relativePath: "compose.yaml" } }],
          },
        ]);
        expect(
          report.outcomes.find(({ ruleId }) => ruleId === "ENV-001")?.environmentResolution,
        ).toMatchObject({ requiredMissing: 1, supplied: 0, required: 1, declarations: 4 });
        expect(JSON.stringify(report)).not.toContain("synthetic-env-canary");
      },
    );
  });

  it("does not let a sibling service satisfy another service's startup contract", async () => {
    await fixture(
      {
        "package.json": '{"type":"module"}',
        Dockerfile: "FROM node:22\nWORKDIR /code\nCOPY . ./\n",
        "main.mjs": 'if (!process.env.SERVICE_TOKEN) throw new Error("stop");',
        "compose.yaml": JSON.stringify({
          services: {
            good: {
              build: ".",
              command: ["node", "./main.mjs"],
              environment: { SERVICE_TOKEN: "synthetic-env-canary" },
            },
            typo: {
              build: ".",
              command: ["node", "./main.mjs"],
              environment: { SERVICETOKEN: "synthetic-env-canary" },
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ category: "environment" });
        expect(report.findings).toMatchObject([
          { ruleId: "ENV-003", service: "typo", application: "root" },
        ]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "ENV-001")).toMatchObject({
          status: "unavailable",
          environmentResolution: { ambiguous: 1, supplied: 0 },
        });
        expect(JSON.stringify(report)).not.toContain("synthetic-env-canary");
      },
    );
  });

  it("reports explicit client-build mapping without reporting the secret value", async () => {
    await fixture(
      {
        "package.json": '{"dependencies":{"next":"^15"}}',
        "next.config.js":
          'module.exports = { env: { CLIENT_SECRET: process.env.CLIENT_SECRET, harmless: "literal-private-canary" } };',
        ".env.local": "CLIENT_SECRET=synthetic-env-canary\n",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "SEC-001" });
        expect(report.findings).toMatchObject([
          {
            ruleId: "SEC-001",
            certainty: "potential",
            rootCause: expect.stringContaining("build configuration"),
          },
        ]);
        expect(JSON.stringify(report)).not.toMatch(/synthetic-env-canary|literal-private-canary/);
      },
    );
  });
});

const infrastructureAnnotations = JSON.parse(
  await readFile(
    new URL("../../benchmarks/diagnostics/infrastructure-v1/ground-truth.json", import.meta.url),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("Docker artifact provenance", () => {
  it.each(infrastructureAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      expect(evaluate(scenario, await sdk.diagnose())).toMatchObject({
        falsePositives: [],
        falseNegatives: [],
        exact: true,
      });
    });
  });

  it("uses the declared Compose build context and target rather than the final stage", async () => {
    await fixture(
      {
        "package.json": '{"workspaces":["services/*"]}',
        "services/relay/package.json": '{"name":"relay"}',
        "services/relay/start.js": "console.log(1);",
        "services/relay/Dockerfile": [
          "FROM scratch AS configured",
          "COPY start.js /different.js",
          'CMD ["node","/start.js"]',
          "FROM scratch AS last",
          "COPY start.js /start.js",
          'CMD ["node","/start.js"]',
        ].join("\n"),
        "compose.yaml":
          "services:\n  relay:\n    build:\n      context: ./services/relay\n      target: configured\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DOCK-006" });
        expect(result.findings).toMatchObject([
          {
            service: "relay",
            application: "services-relay",
            location: { relativePath: "services/relay/Dockerfile" },
            evidence: [{}, { location: { relativePath: "compose.yaml" } }],
          },
        ]);
      },
    );
  });

  it("traces numeric stages and exec-form entrypoint with separate CMD arguments", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        Dockerfile: [
          "FROM scratch AS prep",
          'COPY ["present.js","/artifact/present.js"]',
          "FROM scratch",
          "WORKDIR /app",
          "COPY --from=0 /artifact/present.js ./",
          'CMD ["present.js"]',
          'ENTRYPOINT ["node"]',
        ].join("\n"),
        "present.js": "export {};",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DOCK-006" });
        expect(result.findings).toEqual([]);
        expect(result.outcomes.find(({ ruleId }) => ruleId === "DOCK-006")?.status).toBe(
          "evaluated",
        );
      },
    );
  });

  it("keeps unsupported ignore syntax visible as a partial artifact assessment", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        Dockerfile: 'FROM scratch\nCOPY present.js /present.js\nCMD ["node","/present.js"]\n',
        ".dockerignore": "[ab].js\n",
        "present.js": "export {};",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DOCK-006" });
        expect(result.findings).toEqual([]);
        expect(result.outcomes.find(({ ruleId }) => ruleId === "DOCK-006")).toMatchObject({
          status: "unavailable",
          partial: true,
        });
      },
    );
  });

  it.each([
    { profiles: ["optional"] },
    { entrypoint: ["/provided-by-deployment"] },
    { command: "node runtime.js" },
    { build: { context: ".", target: "$DYNAMIC_STAGE" } },
  ])(
    "preserves incomplete artifact evidence for an unselected or dynamic service",
    async (override) => {
      await fixture(
        {
          "package.json": '{"name":"relay"}',
          Dockerfile: 'FROM scratch\nCOPY present.js /present.js\nCMD ["node","/missing.js"]\n',
          "present.js": "export {};",
          "compose.yaml": JSON.stringify({ services: { relay: { build: ".", ...override } } }),
        },
        async (sdk) => {
          const report = await sdk.diagnose({ rule: "DOCK-006" });
          expect(report.findings).toEqual([]);
          expect(report.outcomes.find(({ ruleId }) => ruleId === "DOCK-006")).toMatchObject({
            status: "unavailable",
            partial: true,
            reasonCode: "unsupported-syntax",
          });
        },
      );
    },
  );

  it.each([
    { shared: true, duplicate: false, findings: 1 },
    { shared: false, duplicate: false, findings: 0 },
    { shared: true, duplicate: true, findings: 0 },
  ])(
    "uses only unambiguous Nginx service aliases on shared networks ($shared, $duplicate)",
    async ({ shared, duplicate, findings }) => {
      const network = { edge: { aliases: ["relay"] } };
      await fixture(
        {
          "proxy.conf": "proxy_pass http://relay:9000;\n",
          "compose.yaml": JSON.stringify({
            services: {
              proxy: {
                image: "nginx:alpine",
                volumes: ["./proxy.conf:/etc/nginx/conf.d/site.conf"],
                networks: [shared ? "edge" : "isolated"],
              },
              backend: { image: "node:22", ports: ["9000:3000"], networks: network },
              ...(duplicate ? { shadow: { image: "node:22", networks: network } } : {}),
            },
            networks: { edge: {}, isolated: {} },
          }),
        },
        async (sdk) => {
          const result = await sdk.diagnose({ rule: "PROXY-002" });
          expect(result.findings).toHaveLength(findings);
          if (findings) expect(result.findings[0]?.service).toBe("backend");
        },
      );
    },
  );
});

const networkAnnotations = JSON.parse(
  await readFile(
    new URL("../../benchmarks/diagnostics/network-v1/ground-truth.json", import.meta.url),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("Compose listener and network evidence", () => {
  it.each(networkAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      expect(evaluate(scenario, await sdk.diagnose())).toMatchObject({
        falsePositives: [],
        falseNegatives: [],
        exact: true,
      });
    });
  });

  it.each([
    {
      lib: "from flask import Flask",
      instance: "Flask(__name__)",
      call: "app.run(port=4300, host='127.0.0.1')",
    },
    {
      lib: "from fastapi import FastAPI\nimport uvicorn",
      instance: "FastAPI()",
      call: "uvicorn.run(app, port=4300, host='127.0.0.1')",
    },
  ])(
    "recognizes a guarded literal Python listener ($instance)",
    async ({ lib, instance, call }) => {
      await fixture(
        {
          "pyproject.toml": '[project]\nname="router"\n',
          Dockerfile: "FROM python:3.12\nWORKDIR /app\nCOPY . ./\n",
          "server.py": [lib, "app = " + instance, 'if __name__ == "__main__":', "    " + call].join(
            "\n",
          ),
          "compose.yaml": JSON.stringify({
            services: {
              edge: { build: ".", command: ["python", "server.py"], ports: ["8080:4300"] },
            },
          }),
        },
        async (sdk) => {
          const r = await sdk.diagnose({ rule: "NET-002" });
          expect(r.findings).toMatchObject([
            { service: "edge", description: expect.stringContaining("loopback") },
          ]);
        },
      );
    },
  );

  it("uses only explicitly selected overlays and profiles to resolve listener ports", async () => {
    await fixture(
      {
        "package.json": '{"name":"network-fixture"}',
        Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
        "app.js":
          "const app = require('node:http').createServer(); app.listen(process.env.PORT ?? 3000);",
        "compose.yaml": JSON.stringify({
          services: {
            edge: {
              build: ".",
              command: ["node", "app.js"],
              ports: ["9000:3000"],
              profiles: ["preview"],
            },
          },
        }),
        "compose.preview.yaml": JSON.stringify({
          services: { edge: { environment: { PORT: "4000" } } },
        }),
      },
      async (sdk) => {
        const files = ["compose.yaml", "compose.preview.yaml"];
        expect((await sdk.diagnose({ rule: "NET-002" })).findings).toEqual([]);
        expect(
          (await sdk.diagnose({ rule: "NET-002", compose: { files, profiles: [] } })).findings,
        ).toEqual([]);
        const report = await sdk.diagnose({
          rule: "NET-002",
          compose: { files, profiles: ["preview"] },
        });
        expect(report.findings).toMatchObject([
          {
            ruleId: "NET-002",
            service: "edge",
            evidence: [
              {},
              { location: { relativePath: "app.js" } },
              { location: { relativePath: "Dockerfile" } },
              { location: { relativePath: "compose.preview.yaml" } },
            ],
          },
        ]);
      },
    );
  });

  it("inherits numerical ARG and ENV across the selected stages and respects runtime overrides", async () => {
    await fixture(
      {
        "package.json": '{"name":"network-fixture"}',
        Dockerfile: [
          "ARG BUILD_PORT=3000",
          "FROM node:22 AS base",
          "ARG BUILD_PORT",
          "WORKDIR /app",
          "COPY . ./",
          "FROM base AS api",
          "ENV PORT=${BUILD_PORT}",
          'CMD ["node","app.js"]',
          "FROM node:22 AS other",
        ].join("\n"),
        "app.js":
          "const app = require('node:http').createServer(); app.listen(process.env.PORT ?? 3000);",
        "compose.yaml": JSON.stringify({
          services: {
            inherited: {
              build: { context: ".", target: "api", args: { BUILD_PORT: 4200 } },
              ports: ["9000:4201"],
            },
            override: {
              build: { context: ".", target: "api", args: { BUILD_PORT: 4200 } },
              ports: ["9000:4300"],
              environment: ["PORT=4300"],
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "NET-002" });
        expect(report.findings).toMatchObject([{ service: "inherited", ruleId: "NET-002" }]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "NET-002")?.status).toBe(
          "evaluated",
        );
      },
    );
  });

  it.each([
    {
      startup: "const app = require('express')(); app.listen(4100); app.listen(4101);",
      docker: "COPY . ./",
      config: {},
    },
    {
      startup: "const arbitrary = { listen() {} }; arbitrary.listen(4100);",
      docker: "COPY . ./",
      config: {},
    },
    {
      startup: "const app = require('express')(); app.listen(process.env.PORT || 4100);",
      docker: "COPY . ./",
      config: { env_file: "runtime.env" },
    },
    {
      startup: "const app = require('express')(); app.listen(4100);",
      docker: "COPY . ./",
      config: { network_mode: "service:neighbor" },
    },
    {
      startup: "const app = require('express')(); app.listen(4100);",
      docker: "COPY . ./\nRUN rm -f app.js",
      config: {},
    },
  ])(
    "keeps ambiguous startup and externally supplied listeners unresolved",
    async ({ startup, docker, config }) => {
      await fixture(
        {
          "package.json": '{"name":"listener-check","dependencies":{"express":"^5"}}',
          Dockerfile: "FROM node:22\nWORKDIR /app\n" + docker + "\n",
          "app.js": startup,
          "runtime.env": "PORT=4100",
          "compose.yaml": JSON.stringify({
            services: {
              edge: { build: ".", command: ["node", "app.js"], ports: ["8080:4101"], ...config },
            },
          }),
        },
        async (sdk) => {
          const report = await sdk.diagnose({ rule: "NET-002" });
          expect(report.findings).toEqual([]);
          expect(report.outcomes.find(({ ruleId }) => ruleId === "NET-002")?.status).toBe(
            "unavailable",
          );
        },
      );
    },
  );

  it("accepts long-form TCP mappings and resolves imported HTTP server aliases", async () => {
    await fixture(
      {
        "package.json": '{"name":"listener-check","type":"module"}',
        Dockerfile: 'FROM node:22\nWORKDIR /app\nCOPY . ./\nCMD ["node","app.js"]\n',
        "app.js":
          'import {createServer as makeServer} from "node:http"; const app = makeServer(); app.listen(4100, () => {});',
        "compose.yaml": JSON.stringify({
          services: {
            edge: {
              build: {
                dockerfile: "Dockerfile",
              },
              ports: [{ published: 8080, target: 4101, protocol: "tcp" }],
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "NET-002" });
        expect(report.findings).toMatchObject([{ service: "edge", certainty: "potential" }]);
      },
    );
  });

  it("rejects missing, repeated, escaping and externally included overlay selections", async () => {
    await fixture(
      {
        "compose.yaml": "services:\n  edge:\n    build: .\n    ports: ['8080:3000']\n",
        "compose.external.yaml": "include: [other.yaml]\nservices: {}\n",
        "compose.extend.yaml": "services:\n  edge:\n    extends: remote\n",
      },
      async (sdk) => {
        for (const files of [
          [],
          ["compose.yaml", "compose.yaml"],
          ["../compose.yaml"],
          ["compose.yaml", "compose.missing.yaml"],
          ["compose.yaml", "compose.external.yaml"],
          ["compose.yaml", "compose.extend.yaml"],
        ]) {
          const report = await sdk.diagnose({ rule: "NET-002", compose: { files } });
          expect(report.findings).toEqual([]);
          expect(report.outcomes.find(({ ruleId }) => ruleId === "NET-002")?.status).toBe(
            "unavailable",
          );
        }
      },
    );
  });

  it("keeps custom merge tags and dynamic port sequences unresolved", async () => {
    await fixture(
      {
        "compose.yaml": "services:\n  edge:\n    build: .\n    ports: ['8080:3000']\n",
        "compose.tagged.yaml": "services:\n  edge:\n    ports: !reset []\n",
        "compose.sequence.yaml": "services:\n  edge:\n    ports: ['8080:${DYNAMIC_PORT}']\n",
      },
      async (sdk) => {
        for (const overlay of ["compose.tagged.yaml", "compose.sequence.yaml"]) {
          const report = await sdk.diagnose({
            rule: "NET-002",
            compose: { files: ["compose.yaml", overlay] },
          });
          expect(report.findings).toEqual([]);
          expect(report.outcomes.find(({ ruleId }) => ruleId === "NET-002")).toMatchObject({
            status: "unavailable",
            reasonCode: "unsupported-syntax",
          });
        }
      },
    );
  });

  it.each([
    {
      cmd: ["next", "start", "--port", "4100", "--hostname", "0.0.0.0"],
      port: "8080:4101",
      findings: 1,
    },
    {
      cmd: ["vite", "preview", "--strictPort", "--port", "4100", "--host", "0.0.0.0"],
      port: "8080:4100",
      findings: 0,
    },
    { cmd: ["uvicorn", "project:app", "--port", "4100"], port: "8080:4100", findings: 1 },
    {
      cmd: ["gunicorn", "project:app", "--bind", "127.0.1.2:4100"],
      port: "8080:4100",
      findings: 1,
    },
    {
      cmd: ["flask", "run", "--port", "4100", "--host", "0.0.0.0"],
      port: "8080:4100",
      findings: 0,
    },
  ])("checks a literal framework startup ($cmd)", async ({ cmd, port, findings }) => {
    await fixture(
      {
        "package.json": '{"name":"network-fixture"}',
        Dockerfile: "FROM node:22\n",
        "compose.yaml": JSON.stringify({
          services: { edge: { build: ".", command: cmd, ports: [port] } },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "NET-002" });
        expect(report.findings).toHaveLength(findings);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "NET-002")?.status).toBe(
          "evaluated",
        );
      },
    );
  });
});

const closureAnnotations = JSON.parse(
  await readFile(
    new URL(
      "../../benchmarks/diagnostics/network-closure-v1/ground-truth-1.0.1.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("network closure annotations", () => {
  it.each(closureAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose(scenario.compose ? { compose: scenario.compose } : {});
      expect(evaluate(scenario, report)).toMatchObject({
        falsePositives: [],
        falseNegatives: [],
        exact: true,
      });
    });
  });
});

describe("shared Compose overlay and proxy routing", () => {
  it("resolves application-relative startup from an explicitly selected working subdirectory", async () => {
    await fixture(
      {
        "package.json": '{"name":"workspace"}',
        Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
        "services/gateway/package.json": '{"name":"gateway"}',
        "services/gateway/main.cjs": "const app=require('http').createServer(); app.listen(4100);",
        "compose.yaml": JSON.stringify({
          services: {
            edge: {
              build: ".",
              command: ["main.cjs"],
              entrypoint: ["node"],
              working_dir: "/app/services/gateway",
              ports: ["9000:4101"],
            },
          },
        }),
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "NET-002" });
        expect(result.findings).toMatchObject([
          {
            service: "edge",
            application: "services-gateway",
            evidence: expect.arrayContaining([
              expect.objectContaining({ location: { relativePath: "services/gateway/main.cjs" } }),
            ]),
          },
        ]);
      },
    );
  });

  it("shares keyed service merges with rules outside listener discovery", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        "compose.yaml": JSON.stringify({
          services: {
            edge: {
              build: { context: ".", args: { KEEP: "1" } },
              ports: ["127.0.0.1:8000:3000"],
              env_file: ["first.env"],
              environment: ["FIRST=enabled"],
              networks: ["inside"],
            },
          },
          networks: { inside: {} },
        }),
        "compose.override.yaml": JSON.stringify({
          services: {
            edge: {
              build: { args: { ADD: "2" } },
              ports: [{ target: 3000, published: 8000, host_ip: "127.0.0.1" }],
              env_file: ["second.env"],
              environment: ["SECOND"],
              networks: { inside: { aliases: ["workload"] } },
            },
          },
        }),
        "first.env": "FIRST=synthetic-env-canary\n",
        "second.env": "SECOND=synthetic-env-canary\n",
      },
      async (sdk) => {
        const probe = {
          ...builtinRules.find(({ id }) => id === "NET-001")!,
          id: "ZZ-COMPOSE-SELECTION",
          applies: () => true,
          evaluate(ctx: Parameters<(typeof builtinRules)[number]["evaluate"]>[0]) {
            const service = ctx.compose.get("compose.yaml")?.services["edge"];
            expect(service).toMatchObject({
              build: { context: ".", args: { KEEP: "1", ADD: "2" } },
              ports: [{ target: 3000, published: 8000, host_ip: "127.0.0.1" }],
              env_file: ["first.env", "second.env"],
              environment: { FIRST: "enabled", SECOND: null },
              networks: { inside: { aliases: ["workload"] } },
            });
            return [];
          },
        };
        const result = await diagnoseWorkspace(
          sdk.config,
          { compose: { files: ["compose.yaml", "compose.override.yaml"] } },
          new RuleRegistry([probe]),
        );
        expect(result.status).toBe("complete");
        expect(JSON.stringify(result)).not.toContain("synthetic-env-canary");
      },
    );
  });

  it("replaces mounted proxy files by container destination while merging network aliases", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
        "start.cjs": "const app=require('http').createServer(); app.listen(4100);",
        "first.conf": "upstream backend { server api:4100; } proxy_pass http://backend;",
        "selected.conf": "upstream backend { server selected:4101; } proxy_pass http://backend;",
        "compose.yaml": JSON.stringify({
          services: {
            proxy: {
              image: "nginx:alpine",
              volumes: ["./first.conf:/etc/nginx/conf.d/site.conf"],
              networks: ["local"],
            },
            api: {
              build: ".",
              command: ["node", "start.cjs"],
              networks: { local: { aliases: ["base"] } },
            },
          },
          networks: { local: {} },
        }),
        "compose.prod.yaml": JSON.stringify({
          services: {
            proxy: {
              volumes: [
                { type: "bind", source: "./selected.conf", target: "/etc/nginx/conf.d/site.conf" },
              ],
            },
            api: { networks: { local: { aliases: ["selected"] } } },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({
          rule: "PROXY-003",
          compose: { files: ["compose.yaml", "compose.prod.yaml"] },
        });
        expect(report.findings).toMatchObject([
          {
            ruleId: "PROXY-003",
            service: "api",
            location: { relativePath: "selected.conf" },
            evidence: expect.arrayContaining([
              expect.objectContaining({ location: { relativePath: "compose.prod.yaml" } }),
            ]),
          },
        ]);
      },
    );
  });

  it("compares the host port for an explicitly host-networked Nginx proxy", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        "proxy.conf": "upstream api { server 127.0.0.1:4100; } proxy_pass http://api;",
        "compose.yaml": JSON.stringify({
          services: {
            proxy: {
              image: "nginx:alpine",
              network_mode: "host",
              volumes: ["./proxy.conf:/etc/nginx/conf.d/site.conf"],
            },
            api: { image: "node:22", ports: ["127.0.0.1:9000:4100"] },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "PROXY-003" });
        expect(report.findings).toMatchObject([
          {
            service: "api",
            certainty: "potential",
            description: expect.stringContaining("host-networked proxy"),
          },
        ]);
      },
    );
  });

  it("treats a same-named upstream using loopback as a potential cross-container mismatch", async () => {
    await fixture(
      {
        "package.json": '{"name":"relay"}',
        Dockerfile: "FROM node:22\nWORKDIR /app\nCOPY . ./\n",
        "start.cjs": "const app=require('http').createServer(); app.listen(4100);",
        "proxy.conf": "upstream api { server 127.0.0.1:4100; } proxy_pass http://api;",
        "compose.yaml": JSON.stringify({
          services: {
            proxy: { image: "nginx:alpine", volumes: ["./proxy.conf:/etc/nginx/conf.d/site.conf"] },
            api: { build: ".", command: ["node", "start.cjs"] },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "PROXY-003" });
        expect(report.findings).toMatchObject([
          {
            service: "api",
            certainty: "potential",
            description: expect.stringContaining("proxy container's loopback"),
          },
        ]);
      },
    );
  });
});

const databaseAnnotations = JSON.parse(
  await readFile(
    new URL("../../benchmarks/diagnostics/database-v1/ground-truth.json", import.meta.url),
    "utf8",
  ),
) as { scenarios: Scenario[] };

describe("database and readiness contracts", () => {
  it.each(databaseAnnotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const result = await sdk.diagnose();
      expect(evaluate(scenario, result)).toMatchObject({
        falsePositives: [],
        falseNegatives: [],
        exact: true,
      });
      expect(JSON.stringify(result)).not.toMatch(/synthetic-db(?:%40|@)canary/);
    });
  });

  const closureAnnotations = JSON.parse(
    readFileSync(
      new URL(
        "../../benchmarks/diagnostics/database-closure-v1/ground-truth-1.0.2.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };

  it.each(closureAnnotations.scenarios)("closure $id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose();
      expect(evaluate(scenario, report)).toMatchObject({ exact: true });
      expect(JSON.stringify(report)).not.toMatch(/synthetic-db(?:%40|@)canary/);
    });
  });

  const finalAnnotations = JSON.parse(
    readFileSync(
      new URL("../../benchmarks/diagnostics/database-final-v1/ground-truth.json", import.meta.url),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };

  it.each(finalAnnotations.scenarios)("final $id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose(scenario.compose ? { compose: scenario.compose } : {});
      expect(evaluate(scenario, report)).toMatchObject({ exact: true });
      expect(report.statistics.filesModified).toBe(0);
      expect(JSON.stringify(report)).not.toMatch(/synthetic-db(?:%40|@)canary|examplepass/);
    });
  });

  it("reads a bounded explicitly selected startup file without partially parsing oversized files", async () => {
    await fixture(
      {
        "package.json":
          '{"name":"stack","dependencies":{"pg":"1.0.0"},"scripts":{"start":"node app.js"}}',
        "app.js":
          "/*" +
          "x".repeat(96 * 1024) +
          '*/\nconst {Pool}=require("pg");\nnew Pool({connectionString:"mongodb://example.test/db"});',
        "other.js":
          "/*" +
          "x".repeat(96 * 1024) +
          '*/\nconst {Pool}=require("pg");\nnew Pool({connectionString:"mongodb://example.test/db"});',
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-003" });
        expect(report.findings.map(({ location }) => location?.relativePath)).toEqual(["app.js"]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DB-003")?.reads?.oversized).toBe(1);
      },
    );
  });

  it("prefers inline Compose values and never emits a client URI", async () => {
    await fixture(
      {
        "package.json": '{"name":"stack","dependencies":{"pg":"1.0.0"}}',
        "app.js":
          'const {Pool} = require("pg");\nnew Pool({connectionString:process.env.APP_DSN});',
        "stack.env": "APP_DSN=postgres://db.example.test/db",
        "compose.yaml": JSON.stringify({
          services: {
            app: {
              build: ".",
              command: ["node", "app.js"],
              env_file: "stack.env",
              environment: { APP_DSN: "mongodb://user:synthetic-db%40canary@db.example.test/db" },
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-003" });
        expect(report.findings).toMatchObject([{ location: { relativePath: "app.js" } }]);
        expect(JSON.stringify(report)).not.toMatch(/synthetic-db|db\.example\.test/);
      },
    );
  });

  it("uses the last declared environment file and validates literal port options", async () => {
    await fixture(
      {
        "package.json": '{"name":"stack","dependencies":{"pg":"1.0.0"}}',
        "app.js": [
          'const {Pool} = require("pg");',
          "new Pool({connectionString:process.env.APP_DSN});",
          'new Pool({host:"db",port:65536});',
          'new Pool({host:"db",port:5432});',
        ].join("\n"),
        "earlier.env": "APP_DSN=postgres://db.example.test/db",
        "later.env": "APP_DSN=mongodb://user:synthetic-db%40canary@db.example.test/db",
        "compose.yaml": JSON.stringify({
          services: {
            api: {
              build: ".",
              command: ["node", "app.js"],
              env_file: ["earlier.env", "later.env"],
            },
            db: { image: "postgres:16" },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-003" });
        expect(report.findings.map(({ location }) => location?.line).sort()).toEqual([2, 3]);
        expect(JSON.stringify(report)).not.toContain("synthetic-db");
      },
    );
  });

  it("resolves shared-network aliases and separate host and port inputs", async () => {
    await fixture(
      {
        "package.json": '{"name":"stack"}',
        "compose.yaml": JSON.stringify({
          services: {
            client: { environment: { PGHOST: "storage", PGPORT: 6432 }, networks: ["private"] },
            database: { image: "postgres:16", networks: { private: { aliases: ["storage"] } } },
          },
          networks: { private: {} },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-003" });
        expect(report.findings).toMatchObject([{ service: "client", certainty: "potential" }]);
      },
    );
  });

  it("compares readiness client and port without reading password flags as ports", async () => {
    await fixture(
      {
        "compose.yaml": JSON.stringify({
          services: {
            user: { depends_on: { db: { condition: "service_healthy" } } },
            admin: { depends_on: { cache: { condition: "service_healthy" } } },
            logs: { depends_on: { sql: { condition: "service_healthy" } } },
            db: {
              image: "postgres:16",
              healthcheck: { test: ["CMD", "pg_isready", "--port", "5433"] },
            },
            cache: { image: "redis:7", healthcheck: { test: ["CMD", "pg_isready"] } },
            sql: {
              image: "mysql:8",
              healthcheck: { test: ["CMD", "mysqladmin", "ping", "-p", "65536"] },
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DB-004" });
        expect(report.findings.map(({ service }) => service).sort()).toEqual(["admin", "user"]);
        expect(report.findings.find(({ service }) => service === "admin")?.rootCause).toContain(
          "different database image family",
        );
        expect(report.findings.find(({ service }) => service === "user")?.rootCause).toContain(
          "different port",
        );
      },
    );
  });

  it("preserves uncertainty for non-default image commands and ambiguous aliases", async () => {
    await fixture(
      {
        "compose.yaml": JSON.stringify({
          services: {
            app: { environment: ["DATABASE_URL=postgres://store:5433/app"], networks: ["local"] },
            cacheApp: { environment: ["REDIS_URL=redis://cache:6379"], networks: ["local"] },
            one: { image: "postgres:16", networks: { local: { aliases: ["store"] } } },
            two: { image: "postgres:16", networks: { local: { aliases: ["store"] } } },
            cache: {
              image: "redis:7",
              command: ["redis-server", "--port", "6379"],
              networks: ["local"],
            },
          },
          networks: { local: {} },
        }),
      },
      async (sdk) => {
        const r = await sdk.diagnose({ rule: "DB-003" });
        expect(r.findings).toEqual([]);
        expect(r.outcomes.find(({ ruleId }) => ruleId === "DB-003")?.status).toBe("unavailable");
      },
    );
  });

  it("keeps dynamic credentials, multiple hosts and external database provisioning outside static proof", async () => {
    await fixture(
      {
        "compose.yaml": JSON.stringify({
          services: {
            hosted: { environment: { SUPABASE_URL: "https://db.example.invalid" } },
            sqlite: { environment: { DATABASE_URL: "file:./local.sqlite" } },
            multi: { environment: { MONGODB_URI: "mongodb://first:27017,second:27017/db" } },
            runtime: { environment: ["PGHOST", "PGPORT"] },
            srv: { environment: { MONGODB_URI: "mongodb+srv://external.example.invalid/db" } },
          },
        }),
      },
      async (sdk) => {
        const r = await sdk.diagnose({ rule: "DB-003" });
        expect(r.findings).toEqual([]);
        expect(r.outcomes.find(({ ruleId }) => ruleId === "DB-003")?.status).toBe("unavailable");
      },
    );
  });

  it("does not infer readiness failures from optional or unresolved profiles", async () => {
    await fixture(
      {
        "compose.yaml": JSON.stringify({
          services: {
            api: {
              depends_on: { db: { condition: "service_healthy" }, worker: { required: false } },
            },
            db: { image: "postgres:16", profiles: ["storage"] },
            worker: { image: "redis:7", profiles: ["jobs"] },
          },
        }),
      },
      async (sdk) => {
        expect((await sdk.diagnose({ rule: "DB-004" })).findings).toEqual([]);
        const r = await sdk.diagnose({
          rule: "DB-004",
          compose: { files: ["compose.yaml"], profiles: ["jobs"] },
        });
        expect(r.findings).toMatchObject([
          { service: "api", description: expect.stringContaining("inactive") },
        ]);
      },
    );
  });

  it("uses the effective overlay and distinguishes completion from health", async () => {
    await fixture(
      {
        "compose.yaml": JSON.stringify({
          services: {
            api: {
              depends_on: {
                db: { condition: "service_healthy" },
                migrate: { condition: "service_completed_successfully" },
              },
            },
            db: { image: "postgres:16" },
            migrate: { image: "node:22" },
          },
        }),
        "compose.live.yaml": JSON.stringify({
          services: { db: { healthcheck: { test: ["CMD", "pg_isready"] } } },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({
          rule: "DB-004",
          compose: { files: ["compose.yaml", "compose.live.yaml"], profiles: [] },
        });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DB-004")?.status).toBe("evaluated");
      },
    );
  });
});

// Independent ownership regression scenarios v1.0.0.
describe("diagnostic ownership boundaries", () => {
  const executable = '{"name":"observatory","scripts":{"start":"node index.js"}}';
  const probe = builtinRules.find(({ id }) => id === "DEP-002")!;
  const registry = new RuleRegistry([
    {
      ...probe,
      applies: () => true,
      evaluate: () => [
        { file: "package.json", detail: "Root manifest" },
        { file: "infra/nginx.conf", detail: "Shared infrastructure" },
        { file: "package-lock.json", detail: "Shared lockfile" },
        { file: "units/lens/optics/index.js", detail: "Nested package" },
        { file: "compose.lens.yaml", service: "lens", detail: "Lens" },
        { file: "compose.lens.yaml", service: "spare", detail: "Spare" },
        { file: "compose.lens.yaml", service: "remote", detail: "Remote" },
        {
          file: "nginx.conf",
          service: "lens",
          detail: "Ambiguous definitions",
          evidence: [
            { file: "compose.lens.yaml", detail: "First" },
            { file: "compose.control.yaml", detail: "Second" },
          ],
        },
      ],
    },
  ]);

  it("distinguishes shared infrastructure from root and nested executable applications", async () => {
    await fixture(
      {
        "package.json": executable.replace("{", '{"workspaces":["units/*"],'),
        "index.js": "console.log(1);",
        "units/lens/package.json": executable,
        "units/lens/index.js": "console.log(2);",
        "units/lens/optics/package.json": '{"name":"optics","exports":"./index.js"}',
        "nginx.conf": "events {}",
        "infra/nginx.conf": "events {}",
        "package-lock.json": '{"lockfileVersion":3}',
        "compose.lens.yaml":
          "services:\n  lens:\n    build: ./units/lens\n  spare:\n    build: ./units/lens\n  remote:\n    build: https://example.invalid/image\n",
        "compose.control.yaml": "services:\n  lens:\n    build: .\n",
      },
      async (sdk) => {
        const result = await diagnoseWorkspace(sdk.config, {}, registry);
        const finding = (description: string) =>
          result.findings.find((item) => item.description === description);
        expect(finding("Root manifest")?.ownership).toMatchObject({
          kind: "application",
          relativePath: ".",
        });
        expect(finding("Shared infrastructure")?.ownership).toEqual({
          kind: "workspace",
          id: "root",
          relativePath: ".",
        });
        expect(finding("Shared lockfile")?.ownership).toMatchObject({ kind: "workspace" });
        expect(finding("Nested package")?.ownership).toMatchObject({
          kind: "package",
          relativePath: "units/lens/optics",
        });
        for (const service of ["Lens", "Spare"])
          expect(finding(service)?.serviceOwnership).toMatchObject({
            kind: "application",
            relativePath: "units/lens",
          });
        expect(finding("Remote")?.serviceOwnership).toEqual({ kind: "unresolved" });
        expect(finding("Ambiguous definitions")?.serviceOwnership).toEqual({ kind: "ambiguous" });
        const filtered = await diagnoseWorkspace(sdk.config, { app: "units\\lens" }, registry);
        expect(filtered.findings.map(({ service }) => service).sort()).toEqual(["lens", "spare"]);
        await expect(
          diagnoseWorkspace(sdk.config, { app: "observatory" }, registry),
        ).rejects.toThrow("must match exactly one");
      },
    );
  });

  it("isolates coordinator, standalone and unresolved ownership across diagnoses", async () => {
    await fixture(
      {
        "package.json": '{"private":true,"workspaces":["modules/*"]}',
        "modules/ephemeris/package.json": '{"name":"ephemeris"}',
      },
      async (coordinator) => {
        await fixture(
          { "package.json": executable, "index.js": "console.log(1)" },
          async (standalone) => {
            const [workspace, app] = await Promise.all([
              diagnoseWorkspace(coordinator.config, { app: "." }, registry),
              diagnoseWorkspace(standalone.config, {}, registry),
            ]);
            const root = (result: typeof workspace) =>
              result.findings.find(({ description }) => description === "Root manifest")?.ownership;
            expect(root(workspace)).toEqual({ kind: "workspace", id: "root", relativePath: "." });
            expect(root(app)).toEqual({ kind: "application", id: "root", relativePath: "." });
            const fresh = await diagnoseWorkspace(coordinator.config, {}, registry);
            expect(root(fresh)).toEqual(root(workspace));
          },
        );
      },
    );
    await fixture({ "notes.txt": "no manifest" }, async (sdk) => {
      const result = await diagnoseWorkspace(sdk.config, {}, registry);
      const finding = result.findings.find(({ description }) => description === "Root manifest");
      expect(finding?.ownership).toEqual({ kind: "unresolved" });
      expect(finding?.application).toBeUndefined();
    });
  });
});

describe("deployment diagnostics", () => {
  it("inspects a virtual import and preserves unsupported resolution", async () => {
    await fixture(
      {
        "package.json": '{"name":"frontend","dependencies":{"vite":"1.0.0"}}',
        "index.js": 'import "virtual:routes";',
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DEP-005" });
        expect(result.findings).toEqual([]);
        expect(result.outcomes.find(({ ruleId }) => ruleId === "DEP-005")).toMatchObject({
          status: "unavailable",
          reasonCode: "unsupported-syntax",
          reason: expect.stringContaining("could not be resolved"),
          reads: { eligible: 1, excluded: 0, inspected: 1, requests: 1 },
          sourceResolution: { candidates: 1, inspected: 1, excluded: 0, unsupported: 1 },
        });
      },
    );
  });
  it("retains an incomplete result when separate local evidence sources are unreadable", async () => {
    await fixture(
      {
        "package.json": '{"name":"root"}',
        ".env.example": "KNOWN=example\n",
        ".env.sample": "# " + "x".repeat(66_000),
        "entry.js": "const observed = process.env.OTHER;\n",
        "large.mjs": "// " + "x".repeat(66_000),
        "compose.yaml":
          "services:\n  proxy:\n    image: nginx\n    volumes: ['./missing.conf:/etc/nginx/conf.d/site.conf:ro']\n",
      },
      async (sdk) => {
        const report = await sdk.diagnose();
        expect(report.status).toBe("partial");
        for (const ruleId of ["ENV-001", "DEP-006", "PROXY-002"]) {
          expect(report.outcomes.find((outcome) => outcome.ruleId === ruleId)).toMatchObject({
            status: "unavailable",
          });
        }
        expect(report.outcomes.find(({ ruleId }) => ruleId === "ENV-001")?.reads).toMatchObject({
          eligible: 4,
          inspected: 2,
          oversized: 2,
        });
        expect(report.findings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ ruleId: "ENV-001", certainty: "potential" }),
          ]),
        );
      },
    );
  });
  it("shares native source inspection across dependency rules without flagging supported imports", async () => {
    await fixture(
      {
        "package.json":
          '{"name":"root","workspaces":["packages/*"],"dependencies":{"root-owned":"1.0.0"}}',
        "packages/app/package.json":
          '{"name":"app","imports":{"#configured":"./present.mjs"},"optionalDependencies":{"optional":"1.0.0"}}',
        "packages/app/main.mjs": [
          'import "root-owned";',
          'import "optional";',
          'import "#configured";',
          'export { example } from "./present.mjs";',
          'export { broken } from "./missing.js";',
        ].join("\n"),
        "packages/app/present.mjs": "export const example = 1;",
        "packages/app/loader.cjs": 'const value = require("undeclared-cjs");',
        "packages/app/types.ts":
          'import { type T } from "types-only"; export { type U } from "types-only";',
      },
      async (sdk) => {
        const report = await sdk.diagnose({ category: "dependencies" });
        expect(
          report.findings.map(({ ruleId, location }) => [ruleId, location?.relativePath]),
        ).toEqual([
          ["DEP-005", "packages/app/loader.cjs"],
          ["DEP-006", "packages/app/main.mjs"],
        ]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-006")?.reads).toMatchObject({
          eligible: 4,
          inspected: 4,
          requests: 4,
          attempts: 0,
          cached: 4,
        });
      },
    );
  });
  it("marks only the relationship-limited rule unavailable", async () => {
    await fixture({ "package.json": '{"name":"budget"}' }, async (sdk) => {
      const base = builtinRules.find(({ id }) => id === "SEC-002")!;
      const limited = {
        ...base,
        applies: () => true,
        evaluate(ctx: Parameters<typeof base.evaluate>[0]) {
          for (let i = 0; i <= 20_000; i++)
            ctx.relationships.component("source", "package.json", String(i));
          return [];
        },
      };
      const next = { ...base, id: "SEC-999", applies: () => true, evaluate: () => [] };
      const result = await diagnoseWorkspace(sdk.config, {}, new RuleRegistry([limited, next]));
      expect(result).toMatchObject({
        status: "partial",
        outcomes: [
          {
            ruleId: "SEC-002",
            status: "unavailable",
            reason: "The shared relationship index reached its resource limit.",
          },
          { ruleId: "SEC-999", status: "evaluated" },
        ],
      });
    });
  });

  it("attributes a file that disappears after inventory separately from exclusions", async () => {
    await fixture(
      { "package.json": '{"name":"gone-file"}', "lost.js": "// source" },
      async (sdk) => {
        const base = builtinRules.find(({ id }) => id === "SEC-002")!;
        const registry = new RuleRegistry([
          {
            ...base,
            applies: () => true,
            async evaluate(ctx) {
              const path = join(sdk.config.projectPath, "lost.js");
              await rm(path);
              try {
                await ctx.text("lost.js");
                await ctx.text("lost.js");
                await ctx.text("not-in-inventory.js");
                return { observations: [], incomplete: true };
              } finally {
                await writeFile(path, "// source");
              }
            },
          },
        ]);
        const report = await diagnoseWorkspace(sdk.config, {}, registry);
        expect(report.outcomes).toMatchObject([
          {
            status: "unavailable",
            reads: {
              eligible: 2,
              inaccessible: 1,
              excluded: 1,
              inspected: 0,
              attempts: 2,
              cached: 1,
              requests: 3,
            },
          },
        ]);
        expect(report.outcomes[0]?.reason).toContain("1 inaccessible");
      },
    );
  });
  it("separates incomplete, unsupported, ambiguous, and resolved configuration evidence", async () => {
    await fixture(
      {
        "package.json": '{"name":"fixture","scripts":{"build":"tsc"}}',
        Dockerfile: "FROM scratch AS base\nFROM scratch AS BASE\n",
        "Dockerfile.dynamic": "FROM ${BASE} AS target\n",
      },
      async (sdk) => {
        const base = builtinRules.find(({ id }) => id === "SEC-002")!;
        let reachedFailure = false;
        const registry = new RuleRegistry([
          {
            ...base,
            applies: () => true,
            evaluate(ctx) {
              expect(
                stageSelection(ctx, "compose.yaml", "first", "missing/Dockerfile", "base")?.state,
              ).toBe("incomplete");
              expect(
                stageSelection(ctx, "compose.yaml", "second", "Dockerfile", "base"),
              ).toMatchObject({
                state: "ambiguous",
                candidates: [expect.any(String), expect.any(String)],
              });
              expect(
                stageSelection(ctx, "compose.yaml", "third", "Dockerfile.dynamic", "target")?.state,
              ).toBe("unsupported");
              expect(
                scriptInvocation(
                  ctx,
                  "ci-command",
                  "ci.yml",
                  "first",
                  "missing/package.json",
                  "npm run build",
                )?.link?.state,
              ).toBe("incomplete");
              expect(
                scriptInvocation(
                  ctx,
                  "ci-command",
                  "ci.yml",
                  "second",
                  "package.json",
                  "npm run build",
                )?.link?.state,
              ).toBe("resolved");
              expect(
                scriptInvocation(ctx, "ci-command", "ci.yml", "third", "package.json", {
                  secret: "canary",
                }),
              ).toBeUndefined();
              expect(
                scriptInvocation(
                  ctx,
                  "ci-command",
                  "ci.yml",
                  "fourth",
                  "package.json",
                  "echo canary",
                ),
              ).toBeUndefined();
              reachedFailure = true;
              throw new Error("synthetic-resolver-error-canary");
            },
          },
        ]);
        const result = await diagnoseWorkspace(sdk.config, {}, registry);
        expect(reachedFailure).toBe(true);
        expect(result.outcomes).toMatchObject([
          { status: "failed", reason: "Rule evaluation failed safely." },
        ]);
        expect(JSON.stringify(result)).not.toContain("synthetic-resolver-error-canary");
      },
    );
  });
  it("attributes unique source outcomes and protects a shared security reserve", async () => {
    const files: Record<string, string> = {
      "package.json": '{"name":"fixture"}',
      "aaa.py": "-----BEGIN PRIVATE KEY-----\n" + "A".repeat(60_000),
      "types.d.ts": "declare const value: string;",
      "oversize.js": "//" + "b".repeat(66_000),
    };
    for (let i = 0; i < 36; i++) files[`src/file-${i}.js`] = "//" + "a".repeat(60_000);
    await fixture(files, async (sdk) => {
      const rules = new RuleRegistry(
        builtinRules.filter(({ id }) => ["DEP-005", "DEP-006", "SEC-002"].includes(id)),
      );
      const result = await diagnoseWorkspace(sdk.config, {}, rules);
      const dep = result.outcomes.find(({ ruleId }) => ruleId === "DEP-005");
      const sec = result.outcomes.find(({ ruleId }) => ruleId === "SEC-002");
      expect(dep?.reads).toMatchObject({
        eligible: 38,
        excluded: 1,
        oversized: 1,
        budget: expect.any(Number),
      });
      expect(dep?.reads?.budget).toBeGreaterThan(0);
      expect(result.outcomes.find(({ ruleId }) => ruleId === "DEP-006")?.reads).toMatchObject({
        budget: dep?.reads?.budget,
        attempts: 0,
      });
      expect(sec?.reads).toMatchObject({ eligible: 39, oversized: 1, cached: expect.any(Number) });
      expect(sec?.reads?.cached).toBeGreaterThan(0);
      expect(sec?.reads?.inspected).toBeGreaterThan(dep?.reads?.inspected ?? Infinity);
      expect(result.findings).toMatchObject([
        { ruleId: "SEC-002", location: { relativePath: "aaa.py" } },
      ]);
      expect(result.statistics.supplementalBytesRead).toBeLessThanOrEqual(2 * 1024 * 1024);
      expect(dep?.reason).toContain("budget-rejected");
      expect(JSON.stringify(result)).not.toContain("A".repeat(128));
    });
  });

  it("discards a cancelled relationship evaluation and recovers with a fresh context", async () => {
    await fixture({ "package.json": '{"name":"fixture"}' }, async (sdk) => {
      const controller = new AbortController();
      const base = builtinRules.find(({ id }) => id === "SEC-002")!;
      const registry = new RuleRegistry([
        {
          ...base,
          applies: () => true,
          evaluate(ctx) {
            const source = ctx.relationships.component("source", "package.json", "")!;
            controller.abort();
            ctx.relationships.relate(
              "environment-provisioning",
              source,
              undefined,
              "incomplete",
              "unreadable-evidence",
              "environment",
            );
            throw new Error("unexpected");
          },
        },
      ]);
      const result = await diagnoseWorkspace(sdk.config, { signal: controller.signal }, registry);
      expect(result).toMatchObject({
        status: "cancelled",
        findings: [],
        outcomes: [{ ruleId: "SEC-002", status: "cancelled" }],
      });
      expect((await sdk.diagnose({ rule: "SEC-002" })).status).toBe("complete");
    });
  });
  it("constructs shared links with scoped evidence and rebuilds them after a manifest changes", async () => {
    await fixture(
      {
        "package.json": '{"name":"root","workspaces":["packages/*"],"engines":{"node":">=22"}}',
        Dockerfile: "FROM node:18 AS base\n",
        "compose.yaml": "services:\n  api:\n    build: {context: ., target: missing}\n",
        "vercel.json": '{"buildCommand":"npm run ship","env":{"SECRET":"synthetic-value-canary"}}',
        "packages/app/package.json": '{"name":"app","dependencies":{"shared":"workspace:*"}}',
        "packages/one/package.json": '{"name":"shared"}',
        "packages/two/package.json": '{"name":"shared"}',
      },
      async (sdk) => {
        const policies = builtinRules.filter(({ id }) =>
          ["DEP-007", "DEPLOY-001", "DOCK-005", "RUN-002"].includes(id),
        );
        const probe = {
          ...policies[0]!,
          id: "ZZ-PROBE",
          evaluate: (ctx: Parameters<(typeof policies)[number]["evaluate"]>[0]) => {
            const index = ctx.relationships;
            expect(index.relationships("workspace-target")).toMatchObject([
              { state: "ambiguous", candidates: [expect.any(String), expect.any(String)] },
            ]);
            expect(index.relationships("build-target")).toMatchObject([
              { state: "unresolved", target: { file: "Dockerfile" } },
            ]);
            expect(index.relationships("selects-runtime")).toMatchObject([
              { state: "contradictory", target: { file: "package.json" } },
            ]);
            expect(JSON.stringify(index.relationships("invokes-script"))).not.toContain(
              "synthetic-value-canary",
            );
            return [];
          },
        };
        const registry = new RuleRegistry([...policies, probe]);
        const result = await diagnoseWorkspace(sdk.config, {}, registry);
        expect(result.statistics.failed).toBe(0);
        expect(result.statistics.supplementalReads?.inspected).toBeGreaterThan(0);
        expect(result.findings.map(({ ruleId }) => ruleId)).toEqual([
          "RUN-002",
          "DEPLOY-001",
          "DOCK-005",
        ]);
        const file = join(sdk.config.projectPath, "package.json");
        const original = await readFile(file, "utf8");
        try {
          await writeFile(
            file,
            JSON.stringify({ ...JSON.parse(original), scripts: { ship: "echo ship" } }),
          );
          expect((await sdk.diagnose({ rule: "DEPLOY-001" })).findings).toEqual([]);
        } finally {
          await writeFile(file, original);
        }
      },
    );
  });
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
          ["DEP-006", "aliased/src/index.ts", 1],
          ["DEP-006", "main.mjs", 4],
        ]);
      },
    );
  });

  it("resolves CommonJS directory entry points and keeps unreadable manifests incomplete", async () => {
    await fixture(
      {
        "package.json": '{"name":"observatory"}',
        "entry.cjs": 'require("./measurements"); require("./unknown");',
        "measurements/package.json": '{"main":"./library/lookup"}',
        "measurements/library/lookup.js": "module.exports = 1;",
        "unknown/package.json": "{ invalid",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-006" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-006")).toMatchObject({
          status: "unavailable",
          sourceResolution: { resolved: 1, incomplete: 1, missing: 0 },
        });
      },
    );
  });

  it("retains ambiguous package conditions and refuses paths outside the workspace", async () => {
    await fixture(
      {
        "package.json": JSON.stringify({
          name: "telescope",
          type: "module",
          imports: {
            "#device": { browser: "./browser.js", default: "./native.js" },
            "#escape": "./../outside.mjs",
            "#modules/*": "./lib/*.js",
            "#modules/internal/*": "./special/*.js",
          },
        }),
        "main.mjs": [
          'import "#device";',
          'import "#escape";',
          'import "#modules/internal/controller";',
        ].join("\n"),
        "native.js": "export const result = 1;",
        "special/controller.js": "export const result = 2;",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-006" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-006")).toMatchObject({
          status: "unavailable",
          sourceResolution: { resolved: 1, unsupported: 2, missing: 0 },
        });
      },
    );
  });

  it("resolves JSONC aliases individually alongside generated and computed imports", async () => {
    await fixture(
      {
        "package.json": '{"name":"control-room","dependencies":{"next":"^15"}}',
        "tsconfig.json": '{ // local paths\n "extends":"./settings/base", }',
        "settings/base.json":
          '{"compilerOptions":{"baseUrl":"..","paths":{"signals":["src/unused","src/signals"]}}}',
        "entry.ts": [
          'import "signals";',
          'import "./.next/types/routes";',
          "async function load(name: string) { return import /* guarded */ (name); }",
        ].join("\n"),
        "src/signals.ts": "export const wavelength = 1;",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-005" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-005")).toMatchObject({
          status: "unavailable",
          sourceResolution: { resolved: 1, unsupported: 1, incomplete: 1, missing: 0 },
        });
      },
    );
  });

  it("follows local dependency aliases and validates package entry selection", async () => {
    await fixture(
      {
        "package.json": '{"workspaces":["modules/*"]}',
        "modules/catalog/package.json": JSON.stringify({
          name: "catalog",
          version: "1.6.0",
          main: "./entries/main.js",
        }),
        "modules/catalog/entries/main.js": "module.exports = 1;",
        "modules/client/package.json": JSON.stringify({
          name: "client",
          type: "module",
          dependencies: {
            alias: "file:../catalog",
            catalog: "^1.5.0",
            secondary: "workspace:../catalog",
          },
          exports: {
            ".": { "node-addons": "./main.mjs" },
            "./server": { require: "./server.cjs" },
          },
        }),
        "modules/client/main.mjs": [
          'import "alias";',
          'import "catalog";',
          'import "secondary";',
          'import "client";',
          'import "client/server";',
        ].join("\n"),
        "modules/client/server.cjs": 'require("client/server");',
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-006" });
        expect(report.findings).toHaveLength(1);
        expect(report.findings[0]).toMatchObject({
          application: "modules-client",
          location: { relativePath: "modules/client/main.mjs", line: 5 },
        });
        expect(
          report.outcomes.find(({ ruleId }) => ruleId === "DEP-006")?.sourceResolution,
        ).toMatchObject({ resolved: 5, missing: 1, unsupported: 0 });
      },
    );
  });

  it("preserves uncertainty for external TypeScript config and nonliteral Vite configuration", async () => {
    await fixture(
      {
        "package.json": '{"name":"dashboard","dependencies":{"vite":"^6","@orbit/config":"^1"}}',
        "tsconfig.json":
          '{"extends":"@orbit/config/tsconfig.json","compilerOptions":{"paths":{"broken":[false]}}}',
        "vite.config.ts": "export default createConfiguration(process.env.TARGET);",
        "app.ts": 'import "unknown-alias"; import "@orbit/config";',
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-005" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-005")).toMatchObject({
          status: "unavailable",
          sourceResolution: { resolved: 1, unsupported: 1 },
        });
      },
    );
  });

  it("keeps package-map fallback arrays and deeply nested conditions unsupported", async () => {
    const nested: unknown = Array.from({ length: 14 }).reduce<unknown>(
      (target) => ({ node: target }),
      "./native.js",
    );
    await fixture(
      {
        "package.json": JSON.stringify({
          imports: {
            "#fallback": ["./native.js"],
            "#nest": nested,
            "#external": "external-target",
          },
        }),
        "main.mjs": 'import "#fallback"; import "#nest"; import "#external";',
        "native.js": "export const found = 1;",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-006" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-006")).toMatchObject({
          status: "unavailable",
          sourceResolution: { unsupported: 3, missing: 0 },
        });
      },
    );
  });

  it("uses static Vite URL aliases and retains unknown plugin targets", async () => {
    await fixture(
      {
        "package.json": '{"devDependencies":{"vite":"^6"}}',
        "entry.ts": 'import "@/model"; import "virtual:plugin-runtime";',
        "src/model.ts": "export const model = 1;",
        "vite.config.ts": [
          'import { fileURLToPath } from "node:url";',
          'export default { resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } } };',
        ].join("\n"),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-005" });
        expect(report.findings).toEqual([]);
        expect(report.outcomes.find(({ ruleId }) => ruleId === "DEP-005")).toMatchObject({
          status: "unavailable",
          sourceResolution: { resolved: 2, unsupported: 1, missing: 0 },
        });
      },
    );
  });

  it("checks workspace protocol ranges and local link declarations", async () => {
    await fixture(
      {
        "package.json": '{"workspaces":["modules/*"]}',
        "modules/client/package.json":
          '{"name":"orbit-ui","dependencies":{"ledger":"workspace:@sky/ledger@^2.0.0","native":"workspace:../ledger","only-local":"link:./absent"}}',
        "modules/ledger/package.json":
          '{"name":"@sky/ledger","version":"1.2.0","exports":"./index.js"}',
        "modules/ledger/index.js": "export const value = 1;",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ category: "dependencies" });
        const findings = report.findings.filter(({ ruleId }) =>
          ["DEP-004", "DEP-007"].includes(ruleId),
        );
        expect(findings).toHaveLength(2);
        expect(findings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ ruleId: "DEP-004", application: "modules-client" }),
            expect.objectContaining({
              ruleId: "DEP-007",
              application: "modules-client",
              description: expect.stringContaining("does not satisfy"),
              evidence: expect.arrayContaining([
                expect.objectContaining({
                  location: { relativePath: "modules/ledger/package.json" },
                }),
              ]),
            }),
          ]),
        );
      },
    );
  });

  it("distinguishes launch-only dev dependencies and keeps build imports declared", async () => {
    await fixture(
      {
        "package.json":
          '{"type":"module","scripts":{"start":"node server.js"},"devDependencies":{"build-helper":"^1"}}',
        "server.js": 'import "build-helper";',
        "plugin.js": 'import "build-helper";',
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "DEP-005" });
        expect(report.findings).toHaveLength(1);
        expect(report.findings[0]).toMatchObject({
          description: expect.stringContaining("development dependency"),
          location: { relativePath: "server.js" },
        });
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
      applies: () => true,
      evaluate: () => {
        throw new Error("canary");
      },
    };
    const unavailable = { ...base, id: "SEC-999", applies: () => true, evaluate: () => undefined };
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

describe("infrastructure security contracts", () => {
  const annotations = JSON.parse(
    readFileSync(
      new URL("../../benchmarks/diagnostics/security-v1/ground-truth-1.0.1.json", import.meta.url),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };

  it.each(annotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const result = await sdk.diagnose(scenario.compose ? { compose: scenario.compose } : {});
      expect(evaluate(scenario, result)).toMatchObject({ exact: true });
      expect(result.statistics.filesModified).toBe(0);
      expect(JSON.stringify(result)).not.toMatch(
        /F7-only-fixture-canary|-----BEGIN PRIVATE KEY-----/u,
      );
    });
  });

  it("follows ARG inheritance without carrying it across unrelated stages", async () => {
    const base = "FROM alpine:3 AS build\nARG API_TOKEN=F7-only-fixture-canary!\n";
    await fixture(
      {
        "package.json": '{"name":"infra"}',
        "inherited/Dockerfile": base + "FROM build AS final\nENV API_TOKEN=$API_TOKEN\n",
        "unrelated/Dockerfile": base + "FROM alpine:3 AS final\nENV API_TOKEN=$API_TOKEN\n",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "SEC-002" });
        const retention = report.findings.filter((finding) =>
          finding.rootCause.includes("retains"),
        );
        expect(retention.map((finding) => finding.location?.relativePath)).toEqual([
          "inherited/Dockerfile",
        ]);
        expect(JSON.stringify(report)).not.toContain("F7-only-fixture-canary");
      },
    );
  });

  it("correlates unrestricted Nginx publication with a recognized administration listener", async () => {
    await fixture(
      {
        "package.json": '{"name":"infra"}',
        "compose.yaml": JSON.stringify({
          services: {
            edge: {
              image: "nginx:alpine",
              ports: ["0.0.0.0:8088:80"],
              volumes: ["./nginx.conf:/etc/nginx/conf.d/default.conf:ro"],
            },
            admin: { image: "adminer:4" },
          },
        }),
        "nginx.conf": "server { location / { proxy_pass http://admin:8080; } }",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "SEC-006" });
        expect(result.findings).toMatchObject([
          { service: "edge", rootCause: expect.stringContaining("administration interface") },
        ]);
      },
    );
  });

  it("retains explicit publish risk when a data volume makes the actual listener uncertain", async () => {
    await fixture(
      {
        "package.json": '{"name":"infra"}',
        "compose.yaml": JSON.stringify({
          services: {
            db: {
              image: "postgres:16",
              volumes: ["./data:/var/lib/postgresql/data"],
              ports: ["0.0.0.0:5432:5432"],
            },
          },
        }),
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "SEC-005" });
        expect(report.findings).toMatchObject([{ service: "db", certainty: "potential" }]);
        expect(report.findings[0]?.rootCause).toContain("depends on deployment controls");
      },
    );
  });

  it("redacts literal client credentials and malformed configuration in reports and relationship IDs", async () => {
    const canary = "F7-only-fixture-canary!";
    await fixture(
      {
        "package.json": '{"name":"infra","dependencies":{"next":"1.0.0"}}',
        "next.config.js": 'module.exports = { env: { MY_API_KEY: "' + canary + '" } };',
        "compose.yaml": 'services:\n  malformed: [password: "' + canary + '"\n',
        Dockerfile: 'FROM alpine\nENV API_KEY="' + canary + '"\n',
      },
      async (sdk) => {
        const capture = {
          ...builtinRules[0]!,
          id: "ZZ-001",
          applies: () => true,
          evaluate(ctx: Parameters<(typeof builtinRules)[number]["evaluate"]>[0]) {
            for (const kind of [
              "environment-provisioning",
              "database-connection",
              "proxy-upstream",
              "security-risk",
            ] as const)
              expect(JSON.stringify(ctx.relationships.relationships(kind))).not.toContain(canary);
            expect(ctx.relationships.relationships("security-risk").length).toBeGreaterThan(0);
            return [];
          },
        };
        const report = await diagnoseWorkspace(
          sdk.config,
          {},
          new RuleRegistry([...builtinRules, capture]),
        );
        expect(report.findings.map((finding) => finding.ruleId)).toEqual(
          expect.arrayContaining(["SEC-001", "SEC-002"]),
        );
        expect(report.outcomes.find((outcome) => outcome.ruleId === "ZZ-001")?.status).toBe(
          "evaluated",
        );
        expect(JSON.stringify(report)).not.toContain(canary);
      },
    );
  });

  it("checks sensitive markers beyond the ordinary read limit in an explicit startup file", async () => {
    const marker = "-----BEGIN PRIVATE KEY-----";
    await fixture(
      {
        "package.json": '{"name":"infra","scripts":{"start":"node app.js"}}',
        "app.js": "/*" + "x".repeat(96 * 1024) + "\n" + marker + "\n*/",
        "other.js": "/*" + "x".repeat(96 * 1024) + "\n" + marker + "\n*/",
      },
      async (sdk) => {
        const report = await sdk.diagnose({ rule: "SEC-002" });
        expect(report.findings.map((item) => item.location?.relativePath)).toEqual(["app.js"]);
        expect(report.outcomes.find((item) => item.ruleId === "SEC-002")?.reads?.oversized).toBe(1);
        expect(JSON.stringify(report)).not.toContain(marker);
      },
    );
  });
});

describe("application lifecycle contracts", () => {
  const annotations = JSON.parse(
    readFileSync(
      new URL("../../benchmarks/diagnostics/lifecycle-v1/ground-truth.json", import.meta.url),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };

  it.each(annotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const result = await sdk.diagnose();
      expect(evaluate(scenario, result)).toMatchObject({ exact: true });
      expect(result.statistics.filesModified).toBe(0);
    });
  });

  it.each([
    { name: "no emit", start: "node ./dist/main.js", noEmit: true, rule: "BUILD-003" },
    { name: "matching artifact", start: "node ./dist/main.js", noEmit: false, rule: undefined },
    {
      name: "wrong artifact in output directory",
      start: "node ./dist/wrong.js",
      noEmit: false,
      rule: "BUILD-003",
    },
  ])("$name", async ({ start, noEmit, rule }) => {
    await fixture(
      {
        "package.json": JSON.stringify({ name: "app", scripts: { build: "tsc", start } }),
        "tsconfig.json": JSON.stringify({
          extends: "./tsconfig.base.json",
          files: ["src/main.ts"],
          compilerOptions: { noEmit },
        }),
        "tsconfig.base.json": JSON.stringify({
          compilerOptions: { rootDir: "src", outDir: "dist" },
        }),
        "src/main.ts": "export {};",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ category: "build" });
        expect(result.findings.map((finding) => finding.ruleId)).toEqual(rule ? [rule] : []);
      },
    );
  });

  it("accepts standard Python dependency group includes", async () => {
    await fixture(
      {
        "pyproject.toml":
          "[project]\nname='app'\n[dependency-groups]\ntest=['pytest']\nall=[{include-group='test'}]\n",
      },
      async (sdk) => {
        const result = await sdk.diagnose({ rule: "DEP-009" });
        expect(result.findings).toEqual([]);
      },
    );
  });
});

describe("lifecycle closure contracts", () => {
  const annotations = JSON.parse(
    readFileSync(
      new URL(
        "../../benchmarks/diagnostics/lifecycle-closure-v1/ground-truth-1.0.2.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };
  it.each(annotations.scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const report = await sdk.diagnose();
      expect(evaluate(scenario, report)).toMatchObject({ exact: true });
      expect(report.statistics.filesModified).toBe(0);
    });
  });
  it.each([
    ["native-final-apt", 2],
    ["native-final-apk", 1],
    ["native-inheritance", 2],
    ["native-stage-copy", 1],
    ["native-stage-only", 0],
    ["native-dynamic-path", 0],
  ] as const)("checks runtime provenance for %s", async (id, count) => {
    await fixture(annotations.scenarios.find((row) => row.id === id)!.files, async (sdk) => {
      let links: number | undefined;
      const probe = {
        ...builtinRules[0]!,
        id: "ZZ-001",
        applies: () => true,
        evaluate(ctx: Parameters<(typeof builtinRules)[number]["evaluate"]>[0]) {
          links = ctx.relationships.relationships("runtime-dependency").length;
          return [];
        },
      };
      await diagnoseWorkspace(sdk.config, {}, new RuleRegistry([...builtinRules, probe]));
      expect(links).toBe(count);
    });
  });
});

describe("final lifecycle acceptance", () => {
  const { scenarios } = JSON.parse(
    readFileSync(
      new URL(
        "../../benchmarks/diagnostics/lifecycle-final-v1/ground-truth-1.0.1.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ) as { scenarios: Scenario[] };
  it.each(scenarios)("$id", async (scenario) => {
    await fixture(scenario.files, async (sdk) => {
      const result = await sdk.diagnose();
      expect(evaluate(scenario, result)).toMatchObject({ exact: true });
      expect(result.statistics.filesModified).toBe(0);
    });
  });
});
