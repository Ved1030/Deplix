# Phase 4.3 implementation report

The worktree began at `2986978` with uncommitted Phase 4 through 4.2 changes.
The pre-change aggregate check exited 0. The previous coverage baseline was
92.10% statements, 80.95% branches, 94.65% functions, and 93.63% lines.

The CLI, SDK, and agent share the diagnostic runner. The runner uses the
scanner inventory and parsed configuration cache, applies source scope and
ownership, then groups observations with matching manifest evidence. This
change adds seven rules to the existing 27, across the same 12 categories.

| Work                  | Status                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Source imports        | Implemented syntax-based imports, nearest manifest ownership, and literal native ESM target checks                                         |
| Workspace packages    | Implemented name-based root manifest workspace resolution. pnpm YAML and protocol aliases remain open                                      |
| Environment mapping   | Implemented one conservative Compose startup guard relationship. Broad environment provisioning remains open                               |
| Evidence completeness | Prioritized production source for key inspection. Explicit unavailable outcomes and read limits still apply                                |
| Docker and Python     | Implemented multi-stage Node and simple Python Docker minimum checks. Docker artifact flow and Python CI remain open                       |
| Build and proxy       | Added explicit TypeScript outDir correlation. Existing Compose proxy checks are preserved, and application-listener inference remains open |
| CLI, SDK and terminal | Existing result contracts and renderer retained. Added deterministic diagnostic phrases                                                    |

The [diagnostic guide](diagnostics.md) lists rules and supported syntax.
The TypeScript compiler dependency already present in the lockfile is now a
runtime dependency so the installed CLI can parse source without project
dependencies. The parser is loaded on demand, does not emit code, and receives
only bounded text from the existing diagnostic context. Cached imports are
scoped to the current diagnostic run. No literal credential values, source
excerpts, or connection strings are included in these new findings.

Controlled fixtures assert independently specified positive and negative
cases for the seven new rules. Fixture contents are compared before and
after diagnosis. General cross-framework accuracy and repair readiness
remain open.

## Evidence and accuracy

The new fixtures returned eight expected findings across the seven rules, with
zero unexpected or missing detections in that controlled sample. Matching
used rule ID and the source location, service, or certainty where asserted.
Sample precision, recall, and F1 were 1.00. An independent cross-framework
corpus is still needed. These results cover the supplied fixture shapes.

Confidence remains 0.65 for these potential issues under the existing
policy. The observed condition and supporting locations come from literal
source or parsed configuration. Runtime resolution, environment injection,
and the effective Docker build can add context outside the inspected data.
The complete tests include healthy scoped imports, type-only imports,
Node builtins, TypeScript aliases, separate workspaces, optional environment
references, and a healthy Compose target.

## Files and remaining work

`src/diagnostics/source.ts` handles imports and `deployment.ts` contains the
linked rules. The registry and production-source scheduling changed in
`rules.ts`. Package metadata promotes the existing TypeScript version.
The agent command registry, integration tests, guide, CLI reference,
architecture, README, and changelog were updated. The changes remain
uncommitted. Package identity, version, coverage gates, and CI matrix
retain their existing values.

| Milestones             | Disposition                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A, M, O, P, Q, S, T, Z | Implemented but partially verified. The baseline, report compatibility, read-only fixtures, and CLI/SDK paths were exercised. Full per-rule auditing and repair metadata remain open |
| B–J, N                 | Implemented but partially verified. The supported relationships have regression fixtures. Their broader syntax and topology remain open                                              |
| K, L                   | Not implemented in this increment. Existing proxy and deployment checks remain available                                                                                             |
| R, U                   | Implemented but partially verified. Timings and a controlled accuracy sample are available. Wider accuracy evaluation remains open                                                   |
| V, W, X, Y             | Verification results appear below. The full terminal acceptance matrix remains open                                                                                                  |

The remaining work includes generalized environment declaration provenance,
workspace alias and exports resolution, Compose network and application
listener correlation, Docker artifact lineage, Python CI, deployment
artifact and working-directory checks, and wider accuracy evaluation.
Phase 4.3 acceptance remains open. Phase 4.4 readiness has not been established.

## Validation

| Coverage                     | Statements | Branches | Functions |  Lines |
| ---------------------------- | ---------: | -------: | --------: | -----: |
| Phase 4.2 global             |     92.10% |   80.95% |    94.65% | 93.63% |
| Phase 4.3 global             |     92.06% |   81.07% |    94.72% | 93.67% |
| Phase 4.3 diagnostic modules |     93.38% |   86.05% |    98.72% | 97.18% |

The unchanged 80% global gates passed. The 85% global branch improvement
target remains open. The Phase 4.3 test and coverage runs each reported 1,241
passing tests across 59 files, up from 1,237. Four Windows junction tests were
skipped in the sandbox. A separate run of the path and configuration suites
outside the sandbox passed all 39 tests with zero skips. The isolated
lockfile installation passed and installed 233 packages.

| Command                 | Exit code |
| ----------------------- | --------: |
| `npm run typecheck`     |         0 |
| `npm run lint`          |         0 |
| `npm run format:check`  |         0 |
| `npm run test`          |         0 |
| `npm run test:coverage` |         0 |
| `npm run check`         |         0 |
| `npm run build`         |         0 |
| `npm pack --dry-run`    |         0 |

## Real workspaces

Human and JSON diagnosis returned zero findings and zero modifications in
all four workspaces. Each report was partial.

| Workspace        | Evaluated checks | Unavailable               |
| ---------------- | ---------------: | ------------------------- |
| Deplix           |               18 | DEP-005, ENV-001, SEC-002 |
| ZipDrop root     |               23 | DEP-005, ENV-001, SEC-002 |
| ZipDrop frontend |               13 | ENV-001, SEC-002          |
| ZipDrop backend  |               12 | DEP-005, ENV-001, SEC-002 |

The reports retain missing declaration evidence and bounded source-read
limitations. Scoped frontend import resolution requires further work for
projects with custom alias or bundler configuration.
ZipDrop Git status was clean and identical before and after diagnosis.

## Performance

Five sequential fresh processes per build and scenario ran on Windows x64
with Node.js 22.17.1. The small, medium, and multi-application fixtures
contained one, eight, and 24 package directories, each with literal source,
package metadata, and a Dockerfile.

| Workspace | Before wall min / median / max (ms) | After wall min / median / max (ms) | Median diagnostic ms before → after |
| --------- | ----------------------------------- | ---------------------------------- | ----------------------------------- |
| Deplix    | 1,022 / 1,118 / 1,270               | 1,758 / 1,788 / 1,980              | 637 → 1,241                         |
| ZipDrop   | 1,656 / 1,907 / 2,041               | 2,348 / 2,476 / 2,630              | 1,306 → 1,971                       |
| Small     | 524 / 585 / 669                     | 968 / 1,010 / 1,140                | 44 → 457                            |
| Medium    | 577 / 646 / 747                     | 1,004 / 1,103 / 1,135              | 118 → 535                           |
| Multi     | 788 / 853 / 915                     | 1,167 / 1,261 / 1,383              | 244 → 711                           |

Cold diagnosis now loads a syntax parser when import analysis runs. The
small fixture median rose by 425 ms and ZipDrop by 569 ms. These comparisons
measure the entire expanded run. They do not isolate parser cost. In one
process, five consecutive ZipDrop SDK diagnoses took 1,936, 1,343, 1,125,
1,412, and 1,176 ms, with about 159 MiB peak RSS for the process.

## Package and terminal

The isolated local tarball passed CLI help, version, scan, diagnosis, rule
catalog, JSON, cross-file import evidence, strict TypeScript declarations,
and SDK diagnosis. The install succeeded after fetching TypeScript metadata
missing from the offline npm cache.

The built CLI was exercised in a Windows PTY for diagnosis, catalog, mode
and workspace switching, wheel and page navigation input, palette,
cancellation, and recovery. The installed CLI displayed the new dependency
finding and its manifest evidence and recommendations. Both sessions
restored the terminal and exited with code 0. Live VS Code host behavior
and the complete visual acceptance matrix remain unverified.
A separate Windows ConPTY run exercised horizontal and vertical resize at
110×24 and 110×32, then multiline input at 65×16 and clean terminal restoration.

Remote CI remains pending for this uncommitted worktree.
