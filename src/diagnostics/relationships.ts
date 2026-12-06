import { createHash } from "node:crypto";
import { posix } from "node:path";

export type ComponentKind =
  | "manifest"
  | "package"
  | "workspace-config"
  | "dependency"
  | "database-client"
  | "healthcheck"
  | "compose-service"
  | "dockerfile"
  | "application-listener"
  | "docker-artifact"
  | "build-artifact"
  | "docker-stage"
  | "deployment-command"
  | "ci-command"
  | "script"
  | "runtime-selection"
  | "runtime-requirement"
  | "source"
  | "environment-declaration";
export type RelationshipKind =
  | "startup-entry"
  | "runtime-dependency"
  | "expects-artifact"
  | "installs-dependencies"
  | "workspace-target"
  | "build-target"
  | "publishes-listener"
  | "copies-artifact"
  | "invokes-script"
  | "selects-runtime"
  | "database-connection"
  | "cache-connection"
  | "service-readiness"
  | "service-healthcheck"
  | "security-risk"
  | "proxy-upstream"
  | "environment-provisioning";
export type Resolution =
  | "resolved"
  | "inferred"
  | "ambiguous"
  | "contradictory"
  | "unresolved"
  | "unsupported"
  | "incomplete";

export interface Component {
  readonly id: string;
  readonly kind: ComponentKind;
  readonly file: string;
  readonly owner?: string;
}

export interface Provenance {
  readonly component: string;
  readonly file: string;
  readonly field: string;
  readonly kind: "observed" | "derived";
}

export interface Relationship {
  readonly id: string;
  readonly kind: RelationshipKind;
  readonly source: Component;
  readonly target?: Component;
  readonly candidates: readonly string[];
  readonly state: Resolution;
  readonly reason:
    | "observed"
    | "missing-target"
    | "unreadable-evidence"
    | "multiple-candidates"
    | "unsupported-syntax"
    | "incompatible";
  readonly confidence: number;
  readonly evidence: readonly Provenance[];
}

function identity(parts: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function append<K, V>(index: Map<K, V[]>, key: K, value: V) {
  const values = index.get(key);
  if (values) values.push(value);
  else index.set(key, [value]);
}

/** Run-local indexed relationship model, with no file access or raw configuration storage. */
export class RelationshipIndex {
  private readonly components = new Map<string, Component>();
  private readonly links = new Map<string, Relationship>();
  private readonly byFile = new Map<string, Component[]>();
  private readonly byOwner = new Map<string, Component[]>();
  private readonly byKind = new Map<ComponentKind, Component[]>();
  private readonly outgoingLinks = new Map<string, Relationship[]>();
  private readonly incomingLinks = new Map<string, Relationship[]>();
  private readonly byRelationshipKind = new Map<RelationshipKind, Relationship[]>();
  private rejected = 0;

  constructor(
    private readonly budget = 20_000,
    private readonly checkpoint: () => void = () => {},
    private readonly evidenceBudget = budget * 2,
    private readonly candidateBudget = 32,
  ) {}
  private evidenceCount = 0;

  get incomplete(): boolean {
    return this.rejected > 0;
  }

  get rejectedCount(): number {
    return this.rejected;
  }

  component(
    kind: ComponentKind,
    path: string,
    selector: string,
    owner?: string,
  ): Component | undefined {
    this.checkpoint();
    const file = posix.normalize(path.replaceAll("\\", "/"));
    if (
      file === ".." ||
      file.startsWith("../") ||
      posix.isAbsolute(file) ||
      /^[A-Za-z]:/u.test(file)
    )
      return;
    const id = identity([kind, file, selector, owner]);
    const existing = this.components.get(id);
    if (existing) return existing;
    if (this.components.size >= this.budget) {
      this.rejected++;
      return;
    }
    const component = Object.freeze({ id, kind, file, ...(owner ? { owner } : {}) });
    this.components.set(id, component);
    append(this.byFile, file, component);
    append(this.byKind, kind, component);
    if (owner) append(this.byOwner, owner, component);
    return component;
  }

  relate(
    kind: RelationshipKind,
    source: Component,
    target: Component | undefined,
    state: Resolution,
    reason: Relationship["reason"],
    field: string,
    candidates: readonly Component[] = [],
  ): Relationship | undefined {
    this.checkpoint();
    if (
      this.components.get(source.id) !== source ||
      (target && this.components.get(target.id) !== target)
    )
      return;
    const unique = new Set<string>();
    for (const candidate of candidates) {
      this.checkpoint();
      if (this.components.get(candidate.id) !== candidate) return;
      unique.add(candidate.id);
      if (unique.size > this.candidateBudget) {
        this.rejected++;
        return;
      }
    }
    const ids = [...unique].sort();
    const id = identity([kind, source.id, target?.id, state, reason, field, ids]);
    const previous = this.links.get(id);
    if (previous) return previous;
    const count = target ? 2 : 1;
    if (this.links.size >= this.budget || this.evidenceCount + count > this.evidenceBudget) {
      this.rejected++;
      return;
    }
    const evidence: Provenance[] = [
      { component: source.id, file: source.file, field, kind: "observed" },
    ];
    if (target)
      evidence.push({ component: target.id, file: target.file, field: "", kind: "derived" });
    const link: Relationship = Object.freeze({
      id,
      kind,
      source,
      ...(target ? { target } : {}),
      state,
      reason,
      confidence:
        state === "resolved" || state === "contradictory" ? 0.95 : state === "inferred" ? 0.65 : 0,
      candidates: Object.freeze(ids),
      evidence: Object.freeze(evidence.map((item) => Object.freeze(item))),
    });
    this.links.set(id, link);
    this.evidenceCount += count;
    append(this.outgoingLinks, source.id, link);
    if (target) append(this.incomingLinks, target.id, link);
    append(this.byRelationshipKind, kind, link);
    return link;
  }

  get(id: string) {
    this.checkpoint();
    return this.components.get(id);
  }
  forFile(file: string): readonly Component[] {
    this.checkpoint();
    return this.byFile.get(posix.normalize(file.replaceAll("\\", "/"))) ?? [];
  }
  forOwner(owner: string): readonly Component[] {
    this.checkpoint();
    return this.byOwner.get(owner) ?? [];
  }
  ofKind(kind: ComponentKind): readonly Component[] {
    this.checkpoint();
    return this.byKind.get(kind) ?? [];
  }
  outgoing(id: string): readonly Relationship[] {
    this.checkpoint();
    return this.outgoingLinks.get(id) ?? [];
  }
  incoming(id: string): readonly Relationship[] {
    this.checkpoint();
    return this.incomingLinks.get(id) ?? [];
  }
  relationships(kind: RelationshipKind): readonly Relationship[] {
    this.checkpoint();
    return this.byRelationshipKind.get(kind) ?? [];
  }
}
