# Phase 4.1 diagnostic expansion

## Scope and baseline

Work started on top of the uncommitted Phase 4 implementation at repository
HEAD `2986978`. Its published local baseline was 15 rules, 1,212 passing
tests, and four Windows junction skips. Baseline coverage was 92.05%
statements, 80.96% branches, 94.31% functions, and 93.36% lines.

Phase 4.1 adds six rules for a total of 21 across 12 categories.
The working tree contains the Phase 4 and 4.1 changes.

## Implementation checklist

| Milestone              | Status                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Audit               | Reviewed the existing catalog, scanner context, runner, and previous validation. Identified ENV-001 and SEC-002 as the baseline unavailable rules |
| B. Rule expansion      | Added Docker startup, Docker and CI runtime, database host port, npm lockfile, and Compose privilege checks                                       |
| C. Cross-file evidence | Linked Dockerfiles, workflows, deployment config, lockfiles, environment files, Compose services, and their applicable manifest evidence          |
| D. Grouping            | Grouped only matching missing script names and manifest paths. Replaced the prior same-file heuristic                                             |
| E. Integration         | Extended the existing CLI and SDK result, with supporting locations available through the existing TUI explanation                                |
| F. Validation          | Added targeted positives, negative controls, dynamic and separate-scope cases, deterministic results, and synthetic redaction checks              |
| G. Closure             | Updated docs. Full acceptance remains open                                                                                                        |

New rule implementation is in `src/diagnostics/expansion.ts`.
The runner, rule definitions, context, and public result types carry the
evidence and grouping metadata. Integration tests exercise the SDK and
direct CLI. The [diagnostic guide](diagnostics.md) contains the complete
rule catalog, evidence requirements, severity and confidence policies, and
CLI, TUI, and SDK usage.

## Outcome and security review

ENV-001 remains unavailable when no readable supported declaration supplies
variable names. That condition leaves runtime provisioning unknown. SEC-002's
supplemental read budget previously charged 64 KiB even for tiny files. It now
charges the checked size and retains a 64 KiB per-file limit and 2 MiB total.
Oversize or inaccessible sources can still make the check unavailable.
The runner reports distinct reasons for exclusions, missing applicable
configuration, missing evidence, failed execution, and cancellation.

The engine reuses the scanner inventory and existing workspace validation.
The supplemental reader checks canonical paths and bounded file reads.
Database URL and lockfile tests assert that synthetic values are absent in
serialized output and that fixture files retain their original bytes.
The runner uses static evidence and performs read-only local inspection.

## Correlation coverage

The Docker and CI runtime checks compare numeric versions with the associated
manifest. Workflow tests include a simple version matrix and a conditional
job. Docker and Vercel commands that name the same missing npm script are
grouped without dropping either source location. A Compose environment-file
fixture tests an internal host-port mismatch with healthy and external
connection controls. The test suite also exercises separate directories with
independent container configurations.

Cross-file reverse proxy and environment naming correlation remain open.
Additional requested subcases remain open, including source-import and local
dependency analysis, broader Dockerfile checks, compound runtime ranges,
Python runtime checks, expanded CI and deployment platform support, and
credential-context classification. The current results cover a conservative
subset of deployment configurations.

## Real-workspace verification

| Workspace | Exit | Report  | Findings                                                   | Evaluated / unavailable | Files inspected | Total diagnostic time |
| --------- | ---: | ------- | ---------------------------------------------------------- | ----------------------- | --------------: | --------------------: |
| Deplix    |    0 | Partial | One potential SEC-001 warning in a diagnostic test fixture | 16 / 2                  |             171 |              1,648 ms |
| ZipDrop   |    0 | Partial | Zero                                                       | 16 / 2                  |             413 |             26,752 ms |

Both reports registered 21 rules, skipped three, and reported zero project file
modifications. Times are single observations under concurrent validation load.
Both projects reported ENV-001 and SEC-002 as unavailable.

The built CLI ran in an 80×24 Windows PTY. The controlled fixture produced
two visible findings and the command palette opened and closed. PgUp and PgDn
changed the visible conversation. The process restored the alternate screen
and exited with code 0. The full manual acceptance matrix, including
horizontal and vertical resize, remains open.

## Real-workspace verification

| Workspace | Exit | Report  | Findings                                                   | Evaluated / unavailable | Files inspected | Total diagnostic time |
| --------- | ---: | ------- | ---------------------------------------------------------- | ----------------------- | --------------: | --------------------: |
| Deplix    |    0 | Partial | One potential SEC-001 warning in a diagnostic test fixture | 16 / 2                  |             171 |              1,648 ms |
| ZipDrop   |    0 | Partial | Zero                                                       | 16 / 2                  |             413 |             26,752 ms |

Both reports registered 21 rules, skipped three, and reported zero project file
modifications. Times are single observations under concurrent validation load.
Both projects reported ENV-001 and SEC-002 as unavailable.

The built CLI ran in an 80×24 Windows PTY. The controlled fixture produced
two visible findings and the command palette opened and closed. PgUp and PgDn
changed the visible conversation. The process restored the alternate screen
and exited with code 0. The full manual acceptance matrix, including
horizontal and vertical resize, remains open.

## Isolated package

The locally built `deplix-0.1.0.tgz` installed offline in a fresh temporary
project. The installed executable displayed its version and help. Scan,
diagnosis, and rule listing returned successful JSON envelopes. The diagnostic
fixture exercised both evidence locations from RUN-002. A strict TypeScript
consumer compiled and executed using the installed SDK. The package opened
the interactive workspace and restored the alternate screen on exit.

## Automated validation

The aggregate check passed TypeScript, lint, formatting, and all 59 test
files. There were 1,216 passing tests and four Windows junction skips.
The focused diagnostic suite passed all eight tests. The production build
generated the CLI, SDK, and TypeScript declarations.

| Validation                                                      | Exit code |
| --------------------------------------------------------------- | --------: |
| TypeScript, lint, formatting, and tests through `npm run check` |         0 |
| `npm run test:coverage`                                         |         0 |
| `npm run build`                                                 |         0 |
| `npm pack --dry-run`                                            |         0 |

| Run              | Statements | Branches | Functions |  Lines |
| ---------------- | ---------: | -------: | --------: | -----: |
| Phase 4 baseline |     92.05% |   80.96% |    94.31% | 93.36% |
| Phase 4.1        |     91.99% |   80.84% |    94.52% | 93.47% |

All four unchanged 80% thresholds passed. The 92% statements and 85%
branches improvement targets remain unmet. One overlapping coverage
invocation failed when its temporary V8 file disappeared. The reported
metrics come from the successful invocation.

Remote CI for the uncommitted changes is unverified. Full Phase 4 acceptance
and Phase 5 readiness remain open.
