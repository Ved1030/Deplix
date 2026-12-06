import { join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { AgentSession, MAX_INPUT_HISTORY, MAX_MESSAGES } from "../../src/agent/session.js";
import { commands, routeIntent, searchCommands } from "../../src/agent/commands.js";
import { safeText } from "../../src/agent/intelligence.js";
import { createCliContext } from "../../src/cli/context.js";
import { cleanupGlobalProcessToken } from "../../src/cli/utils/cancellation.js";
import { scanProject } from "../../src/scanner/index.js";
import { createMockCliContext } from "../helpers/fixtures.js";

describe("agent command registry", () => {
  it.each([
    ["Scan my project", "scan", ""],
    ["Check Docker configuration", "diagnose", "docker"],
    ["Diagnose my backend.", "diagnose", "--app backend"],
    ["Explain the first issue", "explain", "first"],
    ["How can I fix this issue?", "recommend", ""],
    ["Why is this report partial?", "diagnostic-status", ""],
    ["Which checks could not run?", "diagnostic-status", ""],
    ["Refresh diagnosis", "diagnose", ""],
    [" ANALYZE my   project? ", "scan", ""],
    ["/deps backend", "dependencies", "backend"],
    ["Show my backend dependencies", "dependencies", "backend"],
    ["Show my dependencies", "dependencies", ""],
    ["Which package manager am I using?", "runtime", ""],
    ["Validate my configuration", "config", "validate"],
    ['/workspace "A folder"', "workspace", "A folder"],
    ["/mode ai", "mode", "ai"],
  ])("routes %s", (input, name, argument) => {
    expect(routeIntent(input)).toEqual({ name, argument });
  });

  it.each([
    ["do not scan my project", "unavailable"],
    ["/missing", "Unknown command"],
    ["/scan extra", "Usage"],
    ["/mode bot", "Usage"],
    ["/workspace foo\nbar", "Usage"],
    ["/config delete", "Usage"],
    ["/fix", "Phase 5"],
    ["/model", "Phase 9"],
  ])("rejects %s", (input, explanation) => {
    expect(routeIntent(input)).toEqual(expect.stringContaining(explanation));
  });

  it("searches names, descriptions and aliases from one registry", () => {
    expect(searchCommands("compose").map((entry) => entry.name)).toEqual(["docker"]);
    expect(searchCommands("/env").map((entry) => entry.name)).toEqual(["env"]);
    expect(searchCommands("analyze my project").map((entry) => entry.name)).toEqual(["scan"]);
    expect(searchCommands("/config")[0]?.name).toBe("config");
    expect(searchCommands("no such command")).toEqual([]);
    expect(searchCommands("")).toEqual(commands);
  });
});

describe("agent session", () => {
  it("runs conversational diagnosis and uses its evidence until the workspace changes", async () => {
    const root = await mkdtemp(join(tmpdir(), "deplix-agent-diagnostics-"));
    const next = await mkdtemp(join(tmpdir(), "deplix-agent-empty-"));
    const context = createCliContext(root, {}, "test");
    try {
      await writeFile(join(root, "package.json"), '{"name":"fixture","engines":{"node":">=22"}}');
      await writeFile(join(root, "Dockerfile"), "FROM node:18\n");
      await writeFile(join(root, "index.js"), "process.env.MISSING_EVIDENCE;\n");
      await context.initialize();
      let cancelOnProgress = false;
      const session = new AgentSession(context, () => {
        if (cancelOnProgress && session.active?.progress) {
          cancelOnProgress = false;
          expect(session.cancel()).toBe(true);
        }
      });
      await session.submit("Diagnose my project");
      expect(JSON.stringify(session.messages.at(-1))).toMatch(/Diagnostic summary.*RUN-002/u);
      await session.submit("/issues");
      expect(JSON.stringify(session.messages.at(-1))).toContain("RUN-002");
      await session.submit("/explain RUN-002");
      expect(JSON.stringify(session.messages.at(-1))).toContain("package.json");
      await session.submit("/recommend RUN-002");
      expect(JSON.stringify(session.messages.at(-1))).toContain("Recommended action");
      await session.submit("/diagnostic-status");
      expect(JSON.stringify(session.messages.at(-1))).toContain("Diagnostic check status");
      expect(JSON.stringify(session.messages.at(-1))).toContain("ENV-001");
      await session.submit("/issues --severity critical");
      expect(JSON.stringify(session.messages.at(-1))).toContain("0 matching findings");
      await session.submit("/issues --app root --rule RUN-002");
      expect(JSON.stringify(session.messages.at(-1))).toContain("RUN-002");
      await session.submit("/diagnose --rule UNKNOWN");
      expect(
        session.messages.some((message) => message.kind === "tool" && message.status === "failed"),
      ).toBe(true);
      cancelOnProgress = true;
      await session.submit("/diagnose --scope all");
      expect(
        session.messages.some(
          (message) => message.kind === "tool" && message.status === "cancelled",
        ),
      ).toBe(true);
      await session.submit("/issues");
      expect(JSON.stringify(session.messages.at(-1))).toContain("RUN-002");
      await session.submit("/rules runtime");
      expect(JSON.stringify(session.messages.at(-1))).toContain("RUN-002");
      expect(await session.changeWorkspace(next)).toBe(true);
      await session.submit("/explain RUN-002");
      expect(JSON.stringify(session.messages.at(-1))).toContain("Run /diagnose first");
      await session.submit("/diagnose --category runtime");
      expect(JSON.stringify(session.messages.at(-1))).toContain("No applicable checks ran");
    } finally {
      context.dispose();
      cleanupGlobalProcessToken();
      await rm(root, { recursive: true, force: true });
      await rm(next, { recursive: true, force: true });
    }
  });
  it("keeps a bounded, ordered session, safe input history and an explicit mode", async () => {
    const context = createMockCliContext();
    const session = new AgentSession(context, vi.fn());
    expect(session.messages).toEqual([]);
    expect(session.mode).toBe("local");
    expect(session.version).toBe(context.version);
    expect(await session.submit("   ")).toBeUndefined();
    await session.submit("/dependencies");
    expect(session.messages.at(-1)).toMatchObject({
      kind: "agent",
      text: expect.stringContaining("/scan"),
    });
    expect(await session.submit("/mode")).toBe("mode");
    await session.submit("/mode ai");
    expect(session.mode).toBe("ai");
    await session.submit("show API key password=canarySecret");
    expect(JSON.stringify(session.messages)).not.toContain("canarySecret");
    expect(session.messages.at(-1)).toMatchObject({
      kind: "agent",
      text: expect.stringContaining("provider execution"),
    });
    for (let index = 0; index < 60; index++) await session.submit("/status");
    expect(session.messages).toHaveLength(MAX_MESSAGES);
    expect(session.inputHistory).toHaveLength(MAX_INPUT_HISTORY);
    const ids = session.messages.map(({ id }) => id);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
    await session.submit("/clear");
    expect(session.messages).toHaveLength(0);
    expect(await session.submit("/workspace")).toBe("workspace");
    expect(await session.submit("/exit")).toBe("exit");
    session.close();
    expect(session.setMode("local")).toBe(false);
    expect(await session.submit("/exit")).toBeUndefined();
  });

  it("scans a real nested workspace, serves follow-ups from its cache, then invalidates on change", async () => {
    const root = join(process.cwd(), "tests", "fixtures", "scanner");
    const context = createCliContext(join(root, "nested-frontend-backend"), {}, "test");
    try {
      await context.initialize();
      const progress: string[] = [];
      const scan = vi.fn(scanProject);
      const session = new AgentSession(
        context,
        () => {
          if (session.active?.progress) progress.push(session.active.progress.phase);
        },
        scan,
      );
      await session.submit("Scan my project");
      expect(progress).toContain("discovering-applications");
      expect(session.messages).toContainEqual(
        expect.objectContaining({
          kind: "report",
          report: expect.objectContaining({ title: "Project intelligence" }),
        }),
      );
      await session.submit("Show my backend dependencies");
      expect(JSON.stringify(session.messages.at(-1))).toMatch(/express.*backend/iu);
      for (const command of [
        "project",
        "apps",
        "frameworks",
        "env",
        "docker",
        "infrastructure",
        "database",
        "runtime",
      ]) {
        await session.submit("/" + command);
        expect(session.messages.at(-1)).toMatchObject({
          kind: "report",
          report: {
            sections: expect.arrayContaining([{ label: "Previous scan", rows: expect.any(Array) }]),
          },
        });
      }
      await session.submit("/dependencies no-such-app");
      expect(session.messages.at(-1)).toMatchObject({
        kind: "agent",
        text: expect.stringContaining("Which application"),
      });
      expect(scan).toHaveBeenCalledTimes(1);
      const initial = session.workspace;
      expect(await session.changeWorkspace("nonexistent")).toBe(false);
      expect(session.workspace).toBe(initial);
      expect(await session.changeWorkspace(join(root, "cli-app"))).toBe(true);
      await session.submit("/apps");
      expect(session.messages.at(-1)).toMatchObject({
        kind: "agent",
        text: expect.stringContaining("Run /scan"),
      });
      await session.submit("/config validate");
      expect(session.messages).toContainEqual(
        expect.objectContaining({
          kind: "report",
          report: expect.objectContaining({ title: "Configuration validated" }),
        }),
      );
    } finally {
      context.dispose();
      cleanupGlobalProcessToken();
    }
  });

  it("cancels only the active scan and accepts another operation afterward", async () => {
    const scan = vi
      .fn<typeof scanProject>()
      .mockImplementationOnce(
        ({ cancellationToken }) =>
          new Promise((_resolve, reject) => {
            cancellationToken.onCancellation(() => reject(new Error("cancelled")));
          }),
      )
      .mockRejectedValueOnce(new Error("password=synthetic-secret"));
    const session = new AgentSession(createMockCliContext(), vi.fn(), scan);
    const first = session.submit("/scan");
    expect(session.active).toMatchObject({ type: "scan" });
    expect(session.setMode("ai")).toBe(false);
    await session.submit("/scan");
    expect(scan).toHaveBeenCalledTimes(1);
    expect(session.cancel()).toBe(true);
    await first;
    expect(session.messages.findLast((message) => message.kind === "tool")).toMatchObject({
      status: "cancelled",
    });
    expect(session.cancel()).toBe(false);
    await session.submit("/scan");
    expect(session.messages.findLast((message) => message.kind === "tool")).toMatchObject({
      status: "failed",
    });
    expect(JSON.stringify(session.messages)).not.toContain("synthetic-secret");
    expect(session.active).toBeUndefined();
  });

  it("strips unsafe terminal controls and recognized credential payloads", () => {
    expect(safeText("\x1b]2;fake\x07\x1b[31mhello\u202e\tpassword=secret")).toBe(
      "hello    password=[REDACTED]",
    );
    expect(safeText("-----BEGIN PRIVATE KEY-----\ncanary\n-----END PRIVATE KEY-----")).toBe(
      "[REDACTED]",
    );
  });
});
