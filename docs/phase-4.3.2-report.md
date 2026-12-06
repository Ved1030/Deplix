# Phase 4.3.2 implementation report

The shared run-local relationship index is part of diagnosis. Seven existing
rules consume its resolution results across dependencies, Docker, deployment,
CI, runtime, and proxy categories. ENV-001 also records incomplete scoped
declaration evidence. The existing 36 rule identifiers and visible terminal
presentation are preserved.

## Audit and decisions

The starting checkpoint was `15a47e0`, with a clean worktree. The baseline
check and build passed. The baseline had 1,252 passing tests, four Windows
junction skips, and 59 files.

Scanner service relationships and diagnostic relationships serve different
questions. Existing scanner inference selects by service name and offers
heuristic discovery. This change preserves it and builds stricter relationships
from the same inventory, parser cache, and ownership results. A separate
filesystem scan or persisted graph would risk inconsistent or stale evidence.
The run-local index keeps the actual parser and inventory ownership in the
existing context.

The [architecture guide](relationship-intelligence.md) documents the model,
identities, provenance, resolution, bounded indexes, lifecycle, and rule
migration. Existing severity and finding IDs remain governed by the diagnostic
runner. Migrated rules use target locations from their relationships. Duplicate
workspace package names retain multiple candidates rather than being treated
as a unique match.

## Completeness and agent coverage

Supplemental reads now count successful reads, oversized files, cumulative
budget refusals, inaccessible or failed reads, inventory exclusions, and cache
reuse. These counts are aggregate and intentionally contain no filenames or
raw values. DEP-005 and SEC-002 share the same per-run read budget.
ENV-001 represents incomplete application-owned declaration evidence.
The changes retain legitimate partial results and leave deeper source and
environment resolution to the designated later phases.

The agent routes diagnosis to the same diagnostic runner used by the CLI and
SDK, then renders and caches its report. Existing intent tests asserted route
names, while the tested agent cache path centered on scanner results.
The new agent test executes diagnosis directly and checks findings, explanations,
recommendations, status, rule listing, and invalidation on workspace change.
Manual subprocess execution does not contribute to Vitest's in-process module
coverage.

## Files and limitations

`relationships.ts` and `resolution.ts` implement typed indexing and shared
resolution. The diagnostic context, rule modules, runner, and compatible
report statistics integrate the model. Added tests cover normalized identities,
scope separation, indexed queries, ambiguity, budget exhaustion, secret
canaries, fresh resolution after edits, and the active conversational path.
The CLI layout, scanner service graph, dependency versions, and CI matrix
remain unchanged.

Full extraction and query-driven resolution for all named future component
types are still open. This increment does not complete import or environment
provenance, Docker artifact lineage, or general Compose network reasoning.
Remote CI is pending. Changes remain uncommitted.

## Coverage

The standalone and coverage suites each reported 1,257 passing tests and
four Windows junction skips across 60 files. The targeted path and
configuration run outside the sandbox passed all 39 tests with zero skips.

| Measurement                   | Statements | Branches | Functions |  Lines |
| ----------------------------- | ---------: | -------: | --------: | -----: |
| Phase 4.3.1 global            |     92.04% |   81.16% |    94.72% | 93.81% |
| Phase 4.3.2 global            |     92.66% |   82.32% |    95.96% | 94.61% |
| Phase 4.3.2 diagnostics       |     91.76% |   84.51% |    98.51% | 96.50% |
| Relationship index            |     98.38% |   85.41% |      100% |   100% |
| Agent diagnostic presentation |     45.65% |   32.60% |    85.71% | 54.05% |

All mandatory 80% global thresholds passed. Diagnostic statement and branch
targets, relationship index branch coverage, and the long-term global 85%
branch goal remain open. New resolver failure branches and filter variants
account for some of the uncovered paths.

## Package and terminal

The isolated tarball installed offline. Its executable passed scan, diagnosis,
rule listing and JSON checks. The installed SDK returned the expected linked
deployment finding, including both evidence locations, and compiled in a
strict TypeScript consumer.

The Windows PTY run exercised diagnosis, cached issues, status, rules,
workspace switching, cancellation and recovery, PgUp, multiline input,
and the command palette. Exit restored the alternate screen and returned 0.
A separate Windows ConPTY run exercised horizontal and vertical resizing
and multiline input at 65×16. It confirmed clean restoration. Live VS Code
and the full visual matrix remain unverified for this increment.
ZipDrop's Git status was unchanged around an independent read-only diagnosis.

## Command results

| Command                 | Final exit |
| ----------------------- | ---------: |
| `npm run typecheck`     |          0 |
| `npm run lint`          |          0 |
| `npm run format:check`  |          0 |
| `npm run test`          |          0 |
| `npm run test:coverage` |          0 |
| `npm run check`         |          0 |
| `npm run build`         |          0 |
| `npm pack --dry-run`    |          0 |

One aggregate invocation caught an unformatted test assertion. Formatting
was corrected before the successful aggregate and coverage reruns.

## Workspace verification and performance

Deplix and all three ZipDrop workspaces returned partial reports with zero
findings and zero files modified. Root Deplix completed 18 checks, ZipDrop
root 24, frontend 13, and backend 12. DEP-005, ENV-001, and SEC-002 remained
unavailable on both roots and the backend. Frontend had ENV-001 and SEC-002
unavailable. The same outcomes were observed in baseline root runs.

Deplix recorded 156 supplemental reads, one oversized rejection, zero
budget rejections, and 86 cached read returns. ZipDrop root recorded 278 reads,
four oversized files, 117 budget rejections, and 70 cache returns. Neither
root recorded inaccessible reads. Supplemental byte totals held steady at
1,222,506 and 2,097,099 respectively. These counts explain the read-limit
conditions in aggregate. Attribution to each unavailable rule remains open.
ENV-001 lacked readable declaration evidence for at least one eligible
application reference. This does not establish missing external provisioning.

Five sequential fresh-process measurements per build used Windows and Node.js
22.17.1. Controlled workspaces contained one, eight, and 24 applications
with the same manifest and Dockerfile structure.

| Workspace    | Baseline wall min / median / max (ms) | New wall min / median / max (ms) |
| ------------ | ------------------------------------- | -------------------------------- |
| Deplix       | 1,692 / 1,798 / 2,017                 | 1,534 / 1,650 / 1,739            |
| ZipDrop root | 2,041 / 2,182 / 2,524                 | 2,142 / 2,320 / 2,375            |
| Small        | 536 / 548 / 704                       | 567 / 571 / 624                  |
| Medium       | 574 / 605 / 675                       | 550 / 606 / 654                  |
| Large        | 612 / 663 / 713                       | 634 / 691 / 726                  |

ZipDrop's median rose 6.3% with the same evaluated rule count and read volume.
No tested median regressed by 15%. A separate same-process ZipDrop SDK run
measured 1,863, 1,037, 953, 868 and 931 ms, with about 152 MiB peak RSS.
No comparable baseline RSS and no separate extraction or relationship
stage timing were captured.

## Acceptance

Phase 4.3.2 acceptance remains open. The implemented shared model and migration
are exercised end to end. Full per-rule eligibility attribution, comprehensive
graph cancellation scenarios, and the remaining coverage targets are still
open, as are the unsupported relationship types documented above. No later
phase was started.
