# Phase 4.2 diagnostic intelligence

## Starting state and audit

The worktree started at `2986978` with the uncommitted Phase 4 and 4.1 changes.
The diagnostic catalog contained 21 rules. The diagnosis entry points in the
CLI, SDK, and terminal session all call the same runner. The runner reuses the
scanner inventory and parsed-file cache, then resolves finding ownership from
the nearest discovered application. The session keeps its own latest report
and invalidates it when the workspace changes.

The prior built CLI reproduced the three reported synthetic findings. Discovery
had a project ignore matcher, but the inventory traversal used only configured
basename exclusions. The diagnostic runner also lacked an observation scope
policy. These are separate paths to production noise.

## Baseline rule inventory

The diagnostic guide supplies the catalog and severity policy. The baseline
forms below describe the evidence required by each rule and the primary limit
to consider when reviewing its result. Tests exercise the catalog through the
SDK with fixed workspace inputs. Confidence is 0.95 for direct static
contradictions and 0.65 for potential issues.

| Rules                        | Evidence reviewed                                                                  | Principal limitations                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| APP-001                      | npm manifest object and section types                                              | Requires parsed JSON                                                                                  |
| BUILD-001                    | Literal TypeScript reference and local path                                        | Dynamic targets and missing ancestor paths                                                            |
| CI-001                       | GitHub Actions npm command and working-directory manifest                          | Literal commands and supported job structure                                                          |
| DB-001, DB-002               | Compose readiness command or explicitly loaded environment file and port mapping   | Literal ports and known service images. Connection contents withheld                                  |
| DEP-001, DEP-002, DEP-003    | Adjacent lockfile paths, manifest dependency declarations, npm lockfile root entry | Supported package managers and npm lockfile versions 2–3                                              |
| DEPLOY-001                   | Hosting command and resolved npm manifest                                          | Literal commands from supported hosting fields                                                        |
| DOCK-001, DOCK-002, DOCK-003 | Compose context and dependency names, or Docker startup and manifest               | Local paths and bounded Dockerfile syntax. External or merged Compose definitions may supply evidence |
| ENV-001                      | Scanner references and inspected declaration names                                 | Runtime injection remains unknown. Values withheld                                                    |
| NET-001, PROXY-001           | Literal Compose ports and proxy target lines                                       | No live topology or reachability                                                                      |
| RUN-001, RUN-002, RUN-003    | Local version pins, Docker tag, or CI version plus npm engine requirement          | Numeric declarations, single Docker stage, simple CI matrices                                         |
| SEC-001, SEC-002, SEC-003    | Sensitive-looking public reference, key marker, or explicit Compose privilege      | Potential risks require context. Key material withheld                                                |

## Traceability and working checklist

| Phase 4.2 milestones | Starting point and implementation order                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| A                    | Audit execution paths and capture validation before source edits                              |
| B, C                 | Resolve production scope, ignore rules, and evidence metadata first                           |
| D–I                  | Expand conservative package, dependency, runtime, environment, and container checks           |
| J–N                  | Add evidence-backed relationships for proxy, database, platform, security, and root causes    |
| O, P                 | Preserve uncertainty and expose consistent outcomes and counters                              |
| Q, R                 | Benchmark bounded reads and verify workspace isolation                                        |
| S, T                 | Exercise CLI, SDK, and session contracts while preserving terminal presentation               |
| U, V, W              | Validate independent expected findings, false positives, and coverage                         |
| X, Y, Z              | Run workspace checks, terminal acceptance, sequential validation, and isolated package checks |

## Implementation status

The catalog expanded from 21 to 27 rules in the existing 12 categories.
Production scope and root ignore handling now apply to diagnosis. Selecting a
fixture directly gives it a new workspace root. Classification considers
source naming, path context, application ownership, and literal Compose build
references. Existing scanner commands retain their discovery settings.

The runner sorts application ownership once, caches bounded reads, and
preserves available findings from an incomplete rule. It records one outcome
per rule and exposes reasons in the CLI, SDK, and cached agent status. Scope,
expected state, verification guidance, and evidence kind are additive result
metadata. Shared script findings link by resolved manifest and script.
Runtime findings link by the manifest that declares the engine range.

Runtime comparison uses node-semver 7.8.6, already present in the lockfile
as a transitive development dependency. It is now an explicit runtime
dependency. It has an ISC license and supports the existing Node.js matrix.

| Area                                           | Actual status                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production scope and outcomes                  | Implemented for supported conventions, root ignore files, explicit Compose build roots, and key-shaped test evidence                                      |
| App, dependency, Docker, and deployment checks | Expanded for simple startup entries, local npm dependencies, explicit Dockerfile paths, and literal hosting bases                                         |
| Runtime and root-cause grouping                | Expanded npm ranges and grouped Docker, CI, and deployment evidence with known manifest ownership                                                         |
| Proxy and environment evidence                 | Added a Compose-mounted proxy check, required file checks, and application-owned declarations. General environment naming mismatches remain open          |
| Wider rule and platform coverage               | Source-import analysis, Python runtime, multi-stage Docker inference, broader deployment and CI config, and general credential classification remain open |
| Repair readiness                               | Added expected state and verification metadata where supported. Full repair preconditions remain open                                                     |

The complete catalog and supported formats are in the [diagnostic guide](diagnostics.md).

## Accuracy and security

New fixture assertions use independently enumerated findings. They exercise
matched runtime and missing-script groups, shared and isolated proxy networks,
external proxy targets, production and synthetic scope, ignored paths,
application-isolated declarations, and byte-for-byte input preservation.
The proxy finding requires a literal mounted configuration and a shared named
or default Compose network. It remains potential because an application can
listen on an additional port or use a deployment override.

The fixture checks serve as regression evidence for supported cases. They
do not establish a precision, recall, or F1 estimate for the broader catalog.
An independent annotated corpus is still needed for that evaluation.

Private key markers and key-shaped content are processed within the source
read budget. Synthetic security tests verify secret values stay out of JSON.
Diagnostic paths are data and are validated within the workspace. Diagnosis
runs no project code or network probes and applies no repairs. Root ignore
matching uses bounded files and patterns. Nested ignore files and some Git
wildmatch forms remain unsupported.

## Test and coverage evidence

The baseline aggregate check, coverage, build, and package dry run all exited
with code 0. Baseline coverage was measured on the initial Phase 4.1 source.
The standalone Phase 4.2 test run and the coverage run each reported 1,237
passing tests across 59 files and four Windows junction skips. The test
count increased by 21.

| Scope and run                | Statements | Branches | Functions |  Lines |
| ---------------------------- | ---------: | -------: | --------: | -----: |
| Global baseline              |     91.99% |   80.84% |    94.52% | 93.47% |
| Global Phase 4.2             |     92.10% |   80.95% |    94.65% | 93.63% |
| Phase 4.2 diagnostic modules |     94.12% |   87.35% |    99.45% | 97.99% |

All four unchanged 80% thresholds passed. The 85% global branch target
remains open. The diagnostic modules met both improvement targets.

The attempted junction checks can be rerun from a Windows environment
with junction creation and resolution enabled:

```powershell
npm run test -- tests/unit/paths.test.ts tests/unit/config.test.ts
```

| Validation command      | Exit code |
| ----------------------- | --------: |
| `npm run typecheck`     |         0 |
| `npm run lint`          |         0 |
| `npm run format:check`  |         0 |
| `npm run test`          |         0 |
| `npm run test:coverage` |         0 |
| `npm run check`         |         0 |
| `npm run build`         |         0 |
| `npm pack --dry-run`    |         0 |

## Controlled accuracy sample

The six new rule cases expect one detection each, with healthy, dynamic,
optional, external, or isolated configurations alongside them where relevant.
Matching uses rule ID plus the location, status, scope, or owner asserted for
that scenario. The test expectations are independent of the rule
registry. These cases produced six true positives, zero false positives, and
zero false negatives, for precision, recall, and F1 of 1.00 on this small
sample. The grouped runtime and missing-script fixtures verified both
expected group memberships and their retained source evidence.

The earlier three synthetic production findings were false positives for
the production question. The production scope fixture and real Deplix run
verified their disappearance. All-scope diagnosis deliberately reports the
test-scoped public-prefix warning. Existing Git exclusions still apply to
the visual review directory.

## Real-workspace verification

Human and JSON diagnosis agreed on findings and status for the four delivered
workspace runs. All reported zero files modified.

| Workspace        | Findings | Evaluated | Files discovered | Report  |
| ---------------- | -------: | --------: | ---------------: | ------- |
| Deplix           |        0 |        17 |              205 | Partial |
| ZipDrop root     |        0 |        19 |              609 | Partial |
| ZipDrop frontend |        0 |        10 |              398 | Partial |
| ZipDrop backend  |        0 |        10 |              110 | Partial |

All four report ENV-001 as unavailable because inspected declaration evidence
is incomplete and SEC-002 because some source could not be read within the
supplemental limits. A zero-finding partial result carries both reasons.
ZipDrop's Git status was clean and identical before and after a separate
read-only run outside the sandbox.

## Controlled performance

Measurements used five sequential fresh CLI processes per scenario and build
on Windows x64 with Node.js 22.17.1. Wall time includes Node startup and JSON
serialization. The generated cases used one, eight, and 24 package manifests
under the same root workspace pattern, with a simple source file and Node
Dockerfile for each. Repeat against any built version by running the CLI
with `--workspace <path> --json` five times, measuring process wall time, and
reading scan and diagnostic duration from the JSON statistics.

| Scenario          | Before wall min / median / max (ms) | After wall min / median / max (ms) | Before → after scan median (ms) | Before → after diagnosis median (ms) | Inspected before → after | Evaluated before → after | After supplemental bytes |
| ----------------- | ----------------------------------- | ---------------------------------- | ------------------------------- | ------------------------------------ | ------------------------ | ------------------------ | -----------------------: |
| Deplix            | 1,381 / 1,421 / 1,619               | 1,017 / 1,310 / 1,646              | 474 → 425                       | 922 → 753                            | 176 → 166                | 17 → 17                  |                1,161,698 |
| ZipDrop           | 1,788 / 2,260 / 2,552               | 1,889 / 1,919 / 2,541              | 996 → 993                       | 1,478 → 1,412                        | 413 → 410                | 16 → 19                  |                2,097,113 |
| Small             | 476 / 526 / 671                     | 531 / 580 / 613                    | 22 → 22                         | 34 → 43                              | 3 → 3                    | 8 → 10                   |                       38 |
| Medium            | 518 / 621 / 692                     | 620 / 640 / 745                    | 63 → 70                         | 104 → 116                            | 17 → 17                  | 8 → 10                   |                      304 |
| Multi-application | 649 / 714 / 802                     | 736 / 813 / 832                    | 149 → 151                       | 242 → 252                            | 49 → 49                  | 8 → 10                   |                      912 |

The real-workspace medians decreased while the controlled fixtures ran two
more checks and took longer. Warm-session latency and peak memory remain
unmeasured. The previous concurrent-load timing was excluded.

## Installed package and terminal verification

The existing lockfile installed cleanly in an isolated directory. A separate
temporary consumer installed the local tarball. The offline tarball install
needed an uncached semver registry entry and succeeded on retry. The installed
executable passed version, help, scan, diagnosis, rule listing, human output,
and JSON checks. The consumer compiled with strict TypeScript and ran the
public SDK. Both CLI and SDK returned the two expected runtime evidence
locations. The installed package opened a Windows terminal session and
restored it on clean exit.

The built CLI was exercised through a Windows PTY. Workspace and mode
selection, natural-language diagnosis, partial-report status, explanation,
recommendation, multiline input, PgUp and PgDn, wheel input, palette,
workspace switching, cancellation, recovery, and local tools in Advanced
AI mode were observed. Windows ConPTY resize tests exercised 80×24,
112×24, 112×34, and 62×15. Replaying their actual output verified one footer
at the bottom and one shortcut row on each conversation frame. Both terminal
verification paths restored the alternate screen. A live VS Code integrated
terminal host remains unverified.

The full sandbox runs retained four junction skips. The two targeted files
passed all 39 tests, with zero skips, when run outside the sandbox.

## Acceptance and handoff

Phase 4 acceptance remains open. The outstanding implementation includes
general environment naming correlation, source-import and workspace
dependency intelligence, Python and multi-stage runtime analysis, deployment
artifact correlation, and broader security and platform evidence. An
independent cross-ecosystem accuracy corpus, global branch target, and
live VS Code verification are also pending.

Phase 5 readiness has not been established. The working tree contains the
uncommitted Phase 4, 4.1, and 4.2 changes. Their diff covers the diagnostic
engine, discovery matcher, report adapters, package dependency metadata,
tests, and documentation. The six-environment CI workflow is unchanged.
Remote CI remains pending for these changes.
