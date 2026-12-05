import { describe, expect, it } from "vitest";
import { PermissionDeniedError } from "../../src/errors/index.js";
import {
  assertOperationAllowed,
  createDefaultPermissionSettings,
  isOperationAllowed,
  isSensitiveFieldName,
  redactSensitiveFields,
  redactSecrets,
} from "../../src/security/index.js";
import type { PermissionSettings } from "../../src/types/index.js";
import { scanProject } from "../../src/scanner/index.js";
import { CancellationToken } from "../../src/cli/utils/cancellation.js";
import { DEFAULT_MAX_TOTAL_BYTES_READ } from "../../src/constants/index.js";
import path from "node:path";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

describe("redactSecrets", () => {
  it("redacts authorization headers and bearer tokens", () => {
    expect(redactSecrets("Authorization: Bearer abcdef123456")).not.toContain("abcdef123456");
    expect(redactSecrets("token Bearer abcdef123456")).not.toContain("abcdef123456");
  });

  it("redacts named credentials", () => {
    const redacted = redactSecrets("api_key=abcd1234 password=hunter2 access_token=zzzz9999");
    expect(redacted).not.toContain("abcd1234");
    expect(redacted).not.toContain("hunter2");
    expect(redacted).not.toContain("zzzz9999");
  });

  it("redacts credentials embedded in connection URLs", () => {
    const redacted = redactSecrets("postgres://user:secret@localhost:5432/app");
    expect(redacted).toBe("postgres://user:***@localhost:5432/app");
  });

  it("redacts recognizable key formats", () => {
    const redacted = redactSecrets(
      "sk-1234567890abcdef AKIA1234567890ABCDEF ghp_1234567890abcdefghij",
    );
    expect(redacted).not.toContain("sk-1234567890abcdef");
    expect(redacted).not.toContain("AKIA1234567890ABCDEF");
    expect(redacted).not.toContain("ghp_1234567890abcdefghij");
  });

  it("redacts other authorization schemes and quoted named secrets", () => {
    const redacted = redactSecrets(
      'Authorization: Basic dXNlcjpwYXNz authorization: Token abcdef123456 client_secret="shhh1234"',
    );
    expect(redacted).not.toContain("dXNlcjpwYXNz");
    expect(redacted).not.toContain("abcdef123456");
    expect(redacted).not.toContain("shhh1234");
  });

  it("leaves ordinary text intact", () => {
    expect(redactSecrets("deployment succeeded")).toBe("deployment succeeded");
  });

  it("never throws for non-string runtime values", () => {
    const throwing = {
      toString(): string {
        throw new Error("cannot stringify");
      },
    };

    expect(typeof redactSecrets(undefined as unknown as string)).toBe("string");
    expect(typeof redactSecrets(throwing as unknown as string)).toBe("string");
  });
});

describe("isSensitiveFieldName", () => {
  it("detects commonly named credential fields", () => {
    const sensitive = [
      "apiKey",
      "api_key",
      "accessToken",
      "refresh_token",
      "authorization",
      "client_secret",
      "database_password",
      "pwd",
      "privateKey",
      "secretKey",
      "credentials",
      "x-api-key",
    ];

    for (const name of sensitive) {
      expect(isSensitiveFieldName(name), name).toBe(true);
    }
  });

  it("does not flag ordinary field names", () => {
    const ordinary = ["username", "tokenizer", "monkey", "name", "version", ""];
    for (const name of ordinary) {
      expect(isSensitiveFieldName(name), name).toBe(false);
    }
  });
});

describe("redactSensitiveFields", () => {
  it("redacts sensitive values and preserves others", () => {
    expect(
      redactSensitiveFields({
        username: "alice",
        password: "secret",
        apiKey: "key",
        count: 2,
      }),
    ).toEqual({
      username: "alice",
      password: "[REDACTED]",
      apiKey: "[REDACTED]",
      count: 2,
    });
  });

  it("redacts nested credential fields recursively", () => {
    expect(
      redactSensitiveFields({
        database: { host: "localhost", password: "secret" },
        providers: [{ name: "openai", apiKey: "key" }],
      }),
    ).toEqual({
      database: { host: "localhost", password: "[REDACTED]" },
      providers: [{ name: "openai", apiKey: "[REDACTED]" }],
    });
  });

  it("handles cycles and prototype-like keys without polluting prototypes", () => {
    const input: Record<string, unknown> = { name: "safe" };
    input["self"] = input;

    const result = redactSensitiveFields(input);
    // Circular reference should be preserved (memoized), not replaced with a marker
    expect(result["self"]).toBe(result);

    const parsed = JSON.parse('{"__proto__":{"polluted":true},"safe":1}') as Record<
      string,
      unknown
    >;
    const redacted = redactSensitiveFields(parsed);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(Object.getPrototypeOf(redacted)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(redacted, "__proto__")).toBe(true);
  });
});

describe("permissions", () => {
  it("denies every privileged operation by default", () => {
    const settings = createDefaultPermissionSettings();

    expect(settings).toEqual({
      allowFileModification: false,
      allowCommandExecution: false,
      allowNetworkAccess: false,
      allowAiTransmission: false,
    });
    expect(isOperationAllowed(settings, "modify-file")).toBe(false);
    expect(isOperationAllowed(settings, "execute-command")).toBe(false);
    expect(isOperationAllowed(settings, "network-access")).toBe(false);
    expect(isOperationAllowed(settings, "ai-transmit")).toBe(false);
  });

  it("maps operations to their corresponding flags", () => {
    const settings: PermissionSettings = {
      allowFileModification: true,
      allowCommandExecution: false,
      allowNetworkAccess: true,
      allowAiTransmission: false,
    };

    expect(isOperationAllowed(settings, "create-file")).toBe(true);
    expect(isOperationAllowed(settings, "delete-file")).toBe(true);
    expect(isOperationAllowed(settings, "execute-command")).toBe(false);
    expect(isOperationAllowed(settings, "network-access")).toBe(true);
    expect(isOperationAllowed(settings, "ai-transmit")).toBe(false);
  });

  it("throws when an operation is denied", () => {
    const settings = createDefaultPermissionSettings();

    expect(() => assertOperationAllowed(settings, "modify-file")).toThrow(PermissionDeniedError);
  });

  it("allows explicitly permitted operations", () => {
    const settings = createDefaultPermissionSettings();
    settings.allowCommandExecution = true;

    expect(() => assertOperationAllowed(settings, "execute-command")).not.toThrow();
  });
});

describe("secret-canary: scanner never exposes synthetic sensitive values", () => {
  const SECRET_CANARIES = {
    apiKey: "sk-test-1234567890abcdef",
    password: "SuperSecretPassword123!",
    accessToken: "ghp_abcdefghijklmnopqrstuvwxyz123456",
    privateKey:
      "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQD...\n-----END PRIVATE KEY-----",
    dbConnectionString: "postgresql://user:secretpass@localhost:5432/db",
    urlWithCreds: "https://user:token@github.com/org/repo.git",
    dockerComposeEnv: "docker-secret-value",
    dockerfileArg: "arg-secret-value",
    dockerfileEnv: "env-secret-value",
  } as const;

  async function createTempWorkspace(files: Record<string, string>): Promise<string> {
    const workspace = await mkdtemp(path.join(tmpdir(), "deplix-secret-test-"));
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = path.join(workspace, relPath);
      // Ensure parent directory exists
      const dir = path.dirname(fullPath);
      await import("node:fs/promises").then((fs) => fs.mkdir(dir, { recursive: true }));
      await writeFile(fullPath, content, "utf8");
    }
    return workspace;
  }

  async function cleanupWorkspace(workspace: string): Promise<void> {
    await rm(workspace, { recursive: true, force: true });
  }

  function assertNoSecretsInOutput(output: unknown, context: string): void {
    const outputStr = JSON.stringify(output);
    for (const [name, secret] of Object.entries(SECRET_CANARIES)) {
      expect(outputStr, `${context}: ${name} secret leaked`).not.toContain(secret);
    }
  }

  it("does not expose API keys in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/index.ts": `const apiKey = "${SECRET_CANARIES.apiKey}";\nconsole.log(apiKey);`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose passwords in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/config.ts": `const password = "${SECRET_CANARIES.password}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output (password)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose access tokens in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/auth.ts": `const token = "${SECRET_CANARIES.accessToken}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output (access token)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose private keys in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/key.ts": `const key = \`${SECRET_CANARIES.privateKey}\`;`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output (private key)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose database connection strings in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/db.ts": `const conn = "${SECRET_CANARIES.dbConnectionString}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output (db connection)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose credentials in URLs in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/git.ts": `const url = "${SECRET_CANARIES.urlWithCreds}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      assertNoSecretsInOutput(intelligence, "JSON output (URL with creds)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose Docker Compose environment secrets in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "compose.yaml": `services:\n  app:\n    image: test\n    environment:\n      - SECRET_API_KEY=${SECRET_CANARIES.dockerComposeEnv}`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.containers.flatMap((container) => container.composeFiles)).toMatchObject([
        { services: [{ environment: ["SECRET_API_KEY"] }] },
      ]);
      assertNoSecretsInOutput(intelligence, "JSON output (Docker Compose env)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose Dockerfile ARG secrets in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      Dockerfile: `FROM node:20\nARG BUILD_SECRET=${SECRET_CANARIES.dockerfileArg}\nRUN echo "build"`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.containers.flatMap((container) => container.dockerfiles)).toMatchObject([
        { path: "Dockerfile", buildArgs: ["BUILD_SECRET"] },
      ]);
      assertNoSecretsInOutput(intelligence, "JSON output (Dockerfile ARG)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose Dockerfile ENV secrets in JSON output", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      Dockerfile: `FROM node:20\nENV RUNTIME_SECRET ${SECRET_CANARIES.dockerfileEnv}\nCMD ["node", "app.js"]`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      expect(intelligence.containers.flatMap((container) => container.dockerfiles)).toMatchObject([
        { path: "Dockerfile", environmentVariables: ["RUNTIME_SECRET"] },
      ]);
      assertNoSecretsInOutput(intelligence, "JSON output (Dockerfile ENV)");
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose secrets in evidence descriptions", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/index.ts": `const apiKey = "${SECRET_CANARIES.apiKey}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      // Check evidence in all detections
      for (const ev of intelligence.evidence) {
        for (const e of ev.evidences) {
          assertNoSecretsInOutput(e.detail, `evidence detail (${ev.detectorId})`);
        }
      }
    } finally {
      await cleanupWorkspace(workspace);
    }
  });

  it("does not expose secrets in scan warnings", async () => {
    const workspace = await createTempWorkspace({
      "package.json": JSON.stringify({ name: "test", version: "1.0.0" }, null, 2),
      "src/bad.ts": `const token = "${SECRET_CANARIES.accessToken}";`,
    });

    try {
      const intelligence = await scanProject({
        projectRoot: workspace,
        cancellationToken: new CancellationToken(),
        enabledDetectors: [],
        disabledDetectors: [],
        config: {
          maxFileSize: 5 * 1024 * 1024,
          maxFiles: 10000,
          maxDirectoryDepth: 50,
          maxTotalBytesRead: DEFAULT_MAX_TOTAL_BYTES_READ,
          maxConcurrency: 16,
          scanTimeoutMs: 120_000,
          ignoredDirectories: [],
          ignoredFiles: [],
          enableEnvironmentDiscovery: true,
          environmentDiscoveryPolicy: "safe",
        },
      });

      for (const warning of intelligence.warnings) {
        assertNoSecretsInOutput(warning.message, "scan warning");
      }
    } finally {
      await cleanupWorkspace(workspace);
    }
  });
});
