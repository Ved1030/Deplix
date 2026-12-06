import { describe, expect, it } from "vitest";
import { RelationshipIndex } from "../../src/diagnostics/relationships.js";

describe("diagnostic relationship indexes", () => {
  it("rejects foreign components even when their identifiers match", () => {
    const first = new RelationshipIndex();
    const second = new RelationshipIndex();
    const local = first.component("source", "app.js", "")!;
    const foreign = second.component("source", "app.js", "")!;
    expect(local.id).toBe(foreign.id);
    expect(
      first.relate("build-target", foreign, local, "resolved", "observed", ""),
    ).toBeUndefined();
    expect(
      first.relate("build-target", local, foreign, "resolved", "observed", ""),
    ).toBeUndefined();
    expect(
      first.relate("build-target", local, undefined, "ambiguous", "multiple-candidates", "", [
        foreign,
      ]),
    ).toBeUndefined();
    expect(first.outgoing(local.id)).toEqual([]);
  });

  it("does not publish truncated candidate or evidence sets", () => {
    const graph = new RelationshipIndex(8, () => {}, 1, 1);
    const origin = graph.component("compose-service", "compose.yaml", "api")!;
    const first = graph.component("docker-stage", "Dockerfile", "stage-a")!;
    const second = graph.component("docker-stage", "Dockerfile", "stage-b")!;
    expect(
      graph.relate(
        "build-target",
        origin,
        undefined,
        "ambiguous",
        "multiple-candidates",
        "build.target",
        [first, second],
      ),
    ).toBeUndefined();
    expect(
      graph.relate("build-target", origin, first, "resolved", "observed", "build.target"),
    ).toBeUndefined();
    const link = graph.relate(
      "build-target",
      origin,
      undefined,
      "inferred",
      "observed",
      "build.target",
    );
    expect(link?.confidence).toBe(0.65);
    expect(graph.outgoing(origin.id)).toEqual([link]);
    expect(graph.rejectedCount).toBe(2);
  });

  it("checks cancellation during candidate resolution and indexed queries", () => {
    let allowance = Infinity;
    const graph = new RelationshipIndex(10, () => {
      if (--allowance < 0) throw new Error("cancelled");
    });
    const source = graph.component("source", "example.js", "")!;
    const target = graph.component("manifest", "package.json", "")!;
    allowance = 1;
    expect(() =>
      graph.relate(
        "invokes-script",
        source,
        undefined,
        "ambiguous",
        "multiple-candidates",
        "scripts",
        [target],
      ),
    ).toThrow("cancelled");
    expect(() => graph.get(source.id)).toThrow("cancelled");
    expect(() => graph.component("source", "new.js", "")).toThrow("cancelled");
    allowance = Infinity;
    expect(graph.outgoing(source.id)).toEqual([]);
    expect(graph.get("missing")).toBeUndefined();
    expect(graph.forFile("missing")).toEqual([]);
    expect(graph.forOwner("missing")).toEqual([]);
    expect(graph.ofKind("script")).toEqual([]);
    expect(graph.incoming(target.id)).toEqual([]);
    expect(graph.relationships("invokes-script")).toEqual([]);
  });
  it("normalizes separators, retains case, and separates owners and configuration files", () => {
    const graph = new RelationshipIndex();
    const source = graph.component("compose-service", "apps\\a\\compose.yaml", "api", "app-a")!;
    expect(graph.component("compose-service", "apps/a/./compose.yaml", "api", "app-a")).toBe(
      source,
    );
    expect(graph.component("compose-service", "apps/A/compose.yaml", "api", "app-a")?.id).not.toBe(
      source.id,
    );
    const other = graph.component("compose-service", "apps/b/compose.yaml", "api", "app-b")!;
    expect(other.id).not.toBe(source.id);
    expect(graph.get(source.id)).toBe(source);
    expect(graph.forFile("apps\\a\\compose.yaml")).toEqual([source]);
    expect(graph.forOwner("app-b")).toEqual([other]);
    expect(graph.ofKind("compose-service")).toHaveLength(3);
    expect(graph.component("source", "../outside", "")).toBeUndefined();
    expect(graph.component("source", "/outside", "")).toBeUndefined();
    expect(graph.component("source", "C:/outside", "")).toBeUndefined();
  });

  it("indexes conflicting and ambiguous edges and deduplicates evidence", () => {
    const graph = new RelationshipIndex();
    const source = graph.component("dependency", "apps/web/package.json", "canary-secret")!;
    const first = graph.component("package", "packages/a/package.json", "")!;
    const second = graph.component("package", "packages/b/package.json", "")!;
    const link = graph.relate(
      "workspace-target",
      source,
      undefined,
      "ambiguous",
      "multiple-candidates",
      "dependencies",
      [second, first, first],
    )!;
    expect(
      graph.relate(
        "workspace-target",
        source,
        undefined,
        "ambiguous",
        "multiple-candidates",
        "dependencies",
        [first, second],
      ),
    ).toBe(link);
    expect(link.candidates).toEqual([first.id, second.id].sort());
    expect(JSON.stringify(link)).not.toContain("canary-secret");
    const conflict = graph.relate(
      "workspace-target",
      source,
      first,
      "contradictory",
      "incompatible",
      "dependencies",
    )!;
    expect(graph.outgoing(source.id)).toEqual([link, conflict]);
    expect(graph.incoming(first.id)).toEqual([conflict]);
    expect(graph.relationships("workspace-target")).toEqual([link, conflict]);
    expect(conflict.evidence.map(({ file }) => file)).toEqual([
      "apps/web/package.json",
      "packages/a/package.json",
    ]);
  });

  it("retains existing workspace provenance when observation limits are full", () => {
    const graph = new RelationshipIndex(3, () => {}, 2);
    expect(graph.incomplete).toBe(false);
    const source = graph.component("dependency", "workspace/app/package.json", "tool")!;
    const target = graph.component("package", "workspace/tool/package.json", "tool")!;
    expect(graph.forFile("workspace/tool/package.json")).toEqual([target]);
    expect(graph.ofKind("package")).toEqual([target]);
    const first = graph.relate(
      "workspace-target",
      source,
      target,
      "resolved",
      "observed",
      "dependencies",
    );
    expect(
      graph.relate("workspace-target", source, undefined, "unresolved", "missing-target", "other"),
    ).toBeUndefined();
    expect(
      graph.relate("workspace-target", source, target, "resolved", "observed", "dependencies"),
    ).toBe(first);
    expect(graph.incoming(source.id)).toEqual([]);
    expect(graph.incoming(target.id)).toEqual([first]);
    expect(graph.component("source", "..", "")).toBeUndefined();
    expect(graph.incomplete).toBe(true);
  });

  it("reports budget exhaustion and permits existing lookups", () => {
    const graph = new RelationshipIndex(1);
    const source = graph.component("source", "app.mjs", "", "app")!;
    expect(graph.component("source", "second.mjs", "", "app")).toBeUndefined();
    const first = graph.relate(
      "environment-provisioning",
      source,
      undefined,
      "incomplete",
      "unreadable-evidence",
      "environment",
    );
    expect(
      graph.relate(
        "environment-provisioning",
        source,
        undefined,
        "unsupported",
        "unsupported-syntax",
        "environment",
      ),
    ).toBeUndefined();
    expect(graph.component("source", "app.mjs", "", "app")).toBe(source);
    expect(graph.outgoing(source.id)).toEqual([first]);
    expect(graph.incomplete).toBe(true);
  });
});
