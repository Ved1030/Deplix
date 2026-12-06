# Diagnostic relationship intelligence

```mermaid
flowchart LR
  A[Scanner inventory and parsed files] --> B[Diagnostic context]
  B --> C[Supported resolvers]
  C --> D[Run-local relationship index]
  D --> E[Diagnostic rules]
  E --> F[Existing CLI, SDK and agent reports]
```

The diagnostic index uses existing scanner ownership, parsed metadata,
workspace-relative paths, and scope policy. The standalone scanner retains
its existing public service graph. Its name-based inference is useful for
discovery and insufficient by itself for diagnostic contradictions.

A component ID hashes its kind, normalized relative location, local
selector, and ownership. A relationship ID hashes the endpoints, relationship
kind, resolution, field, and sorted candidate IDs. IDs belong to the selected
workspace's relationship index. The same relative configuration
in independent workspaces can produce identical IDs in independent indexes.
Case remains significant. Untrusted names used for selectors are hashed.
Evidence carries the component identity, observed file and field, and
derived related file. It contains no parser objects or raw source.

Resolved links identify a target under supported syntax. Inferred links
retain deployment uncertainty. Ambiguous links retain candidate identities.
Contradictory links identify a supported static inconsistency. Unresolved,
unsupported, and incomplete states capture missing expected targets,
unknown syntax, and missing evidence respectively. Relationship confidence
is separate from the reported finding severity and certainty.

The index supports lookups by component identity, file, owner and kind,
plus incoming, outgoing and relationship-kind queries. Its default caps
are 20,000 components and links each, 40,000 evidence entries in total and
32 candidate IDs per link. Exhaustion makes the affected rule unavailable
and the report partial. Incomplete candidate lists are not published.
Graph construction and indexed queries check the run cancellation token.
Resolvers avoid recursive graph traversal. They retain the existing
workspace, scanner, and supplemental read limits. JSON and SDK report
additions include aggregate supplemental read counts and per-rule `reads`.
The rule file counts are unique within each rule. Requests count all
supplemental read requests, attempts count cache misses, and cached counts
count cache hits. Scanner-parsed declarations may count as inspected without
a supplemental request. File counts are kept separate from declarations that
are absent from the inventory. Names, paths, and raw values from the read
accounting are not added to reports.

The shared read ceiling stays at 2 MiB. When SEC-002 is selected and source
files are present, 512 KiB is reserved until that rule runs. Other rules can
still use successful cached reads. Budget refusals can be reconsidered
when SEC-002 runs or the reserve is released.

The index is created for each diagnosis, populated on demand, and discarded
with that run. The agent caches the existing report, invalidates it on
workspace and configuration changes, and builds a fresh context on explicit
diagnosis. The graph is internal and never serialized in the public result.

| Rule               | Relationship and supported evidence                              |
| ------------------ | ---------------------------------------------------------------- |
| DEP-007            | Literal workspace declaration and scoped package candidates      |
| DOCK-005           | Literal Compose build target and Dockerfile stage aliases        |
| DEPLOY-001, CI-001 | Supported npm script invocation and owning manifest              |
| RUN-002, RUN-003   | Literal Node selection linked to its manifest engine requirement |
| PROXY-002          | Existing supported mounted proxy and Compose port inference      |
| ENV-001            | Incomplete application-scoped declaration evidence               |

Deeper imports, environment provenance, artifact lineage, and general
network topology are deferred. Graph completeness describes supported
resolution under the inputs available to a run.
