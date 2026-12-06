# Phase 4.3.2.1 diagnostic architecture hardening

The worktree started at `15a47e0` with the uncommitted Phase 4.3.2
relationship implementation. This increment keeps all 36 rule IDs and seven
relationship-backed integrations. The approved terminal renderer and package
identity remain unchanged.

## Root causes and changes

The prior read counters were run-wide. They could not distinguish a source
file a rule skipped, a successful shared cache return, and an actual refusal
from the filesystem or budget. An earlier rule could also consume the entire
2 MiB before SEC-002 began.

Each rule now records unique candidates and their final dispositions plus
supplemental requests, fresh attempts, and cached returns. ENV-001 can
reuse safely parsed declarations and retains an incomplete outcome when
local evidence is missing or partially unreadable. Absence of a readable
declaration does not establish production provisioning.

SEC-002 has a 512 KiB reserve within the existing 2 MiB total when selected
and relevant. Successful reads remain shared. Budget refusals can be retried
when the reserve policy changes. No source excerpts or secret values were
added to reports.

The run token now gates index writes and queries. Limits reject incomplete
candidate and evidence sets, and the affected rule reports unavailable.
Foreign graph components are rejected even when stable IDs match. Cancellation
during evaluation discards that rule's observations, retains completed
prior outcomes, and cannot leak graph state into a later diagnosis.

The new fixtures exercise budget starvation, independently counted cache
hits, absent inventory entries, a file removed after discovery, resolver
errors, ambiguous stages, cancellation, and fresh diagnosis. The agent tests
exercise partial results, errors, cancellation with a retained prior report,
follow-ups, and workspace invalidation.

## Package, terminal, and workspace checks

The local tarball installed offline in a fresh external consumer. Its
CLI passed scan, diagnose, rules, and JSON checks, including ENV-001's
zero-candidate attribution. The installed SDK produced the expected linked
deployment finding and compiled with a strict TypeScript consumer.
An interactive session from the installed package diagnosed the same
fixture and exited with code 0 after restoring the alternate screen.

Windows ConPTY verified cancellation, a subsequent rule listing, horizontal
and vertical resizing, multiline input, and alternate-screen restoration.
The session exited with code 0. Live VS Code was not exercised.

ZipDrop's Git status was unchanged across a separate read-only verification.
All 39 path and configuration tests passed outside the sandbox with zero
skips, including the four Windows junction tests.

## Tests and coverage

The final standalone and coverage runs each reported 1,268 passing tests
and four sandbox junction skips across 60 files. Phase 4.3.2 reported 1,257
passing tests. The targeted Windows junction run is recorded above.

| Area                          | Before statements | After statements | Before branches | After branches |
| ----------------------------- | ----------------: | ---------------: | --------------: | -------------: |
| Global                        |            92.66% |           93.26% |          82.32% |         84.06% |
| Diagnostics                   |            91.76% |           93.16% |          84.51% |         88.23% |
| Relationship index            |            98.38% |          100.00% |          85.41% |        100.00% |
| Agent diagnostic presentation |            45.65% |           86.96% |          32.60% |         68.48% |

Global functions and lines reached 96.16% and 95.04%. All mandatory 80%
global thresholds and the four requested module thresholds passed. The
broader global 85% branch goal remains open.

| Validation              | Exit code |
| ----------------------- | --------: |
| `npm run typecheck`     |         0 |
| `npm run lint`          |         0 |
| `npm run format:check`  |         0 |
| `npm run test`          |         0 |
| `npm run test:coverage` |         0 |
| `npm run check`         |         0 |
| `npm run build`         |         0 |
| `npm pack --dry-run`    |         0 |

## Read attribution and performance

One standalone format check ran while report edits were in progress. The
formatted report passed the subsequent standalone and aggregate checks.

The baseline builds did not emit per-rule counts. The table records the
first attributed measurement. Counts are unique files within a rule, except
requests and cache hits. No workspace recorded inaccessible file outcomes.

| Workspace        | Rule    | Candidates | Inspected | Excluded | Oversized | Budget rejected | Requests / cache hits |
| ---------------- | ------- | ---------: | --------: | -------: | --------: | --------------: | --------------------: |
| Deplix           | DEP-005 |        153 |        83 |       69 |         1 |               0 |                84 / 0 |
| Deplix           | ENV-001 |          1 |         1 |        0 |         0 |               0 |                 1 / 0 |
| Deplix           | SEC-002 |        153 |       152 |        0 |         1 |               0 |              153 / 84 |
| ZipDrop root     | DEP-005 |        362 |        62 |      299 |         1 |               0 |                63 / 0 |
| ZipDrop root     | ENV-001 |          0 |         0 |        0 |         0 |               0 |                 0 / 0 |
| ZipDrop root     | SEC-002 |        397 |       276 |        0 |         4 |             117 |              397 / 69 |
| ZipDrop frontend | DEP-005 |        295 |         0 |      295 |         0 |               0 |                 0 / 0 |
| ZipDrop frontend | ENV-001 |          0 |         0 |        0 |         0 |               0 |                 0 / 0 |
| ZipDrop frontend | SEC-002 |        295 |       291 |        0 |         3 |               1 |               295 / 6 |
| ZipDrop backend  | DEP-005 |         51 |        48 |        2 |         1 |               0 |                49 / 0 |
| ZipDrop backend  | ENV-001 |          0 |         0 |        0 |         0 |               0 |                 0 / 0 |
| ZipDrop backend  | SEC-002 |         76 |        75 |        0 |         1 |               0 |               76 / 49 |

The recurring source import outcome on the roots and backend was caused by
one oversized candidate each. The frontend used custom import resolution
and every candidate was excluded. That now yields an explicit
unsupported-syntax outcome. Deplix has one declaration file but still lacks
coverage for some application references. Each ZipDrop workspace had zero
eligible declaration files. The security rule reached the cumulative
budget at ZipDrop root and frontend and encountered oversized files in all
four workspaces. The reserve protects against earlier consumers. It cannot
eliminate SEC-002's own budget and file-size limits.

Five fresh-process runs per build on Windows gave these results. Frontend
and backend were single observations per build. The benchmark preceded the
last correction to frontend's all-excluded outcome. That correction changes
outcome text and does not perform additional source reads.

| Workspace        | Baseline wall min / median / max (ms) | New wall min / median / max (ms) |
| ---------------- | ------------------------------------- | -------------------------------- |
| Deplix           | 1,784 / 1,829 / 1,964                 | 1,612 / 1,780 / 1,988            |
| ZipDrop root     | 2,159 / 2,219 / 2,309                 | 2,170 / 2,286 / 2,514            |
| ZipDrop frontend | 1,769                                 | 1,586                            |
| ZipDrop backend  | 1,335                                 | 1,326                            |

ZipDrop root's median increased 3.0%, below the 15% investigation threshold.
Read byte totals matched the baseline for all four projects. The rule
accounting stores one rule's candidate statuses and discards them between
rules. A separate instrumented ZipDrop spot check reported peak RSS of
120.7 MiB before and 120.0 MiB after. The RSS figures are single observations.

## Acceptance and readiness

Phase 4.3.2's architecture hardening gates are closed. All 36 rules remain
registered, the seven migrated integrations remain active, and the CLI
layout is preserved. All four real workspaces returned matching human and
JSON results with zero findings and zero files modified. All were partial
for the documented evidence limitations. The final build records 18, 24,
12, and 12 evaluated checks for Deplix, ZipDrop root, frontend, and backend
respectively.

The bounded source inspection and unsupported syntax described above
remain legitimate static-analysis limits. Broader relationship extraction
and the global 85% branch engineering target remain deferred. The validated
architecture is ready for Phase 4.3.3 as a separate task. That work has not
started. Changes remain uncommitted and remote CI is pending.
