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

  it("leaves ordinary text intact", () => {
    expect(redactSecrets("deployment succeeded")).toBe("deployment succeeded");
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
      "credentials",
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
