# Phase 4.3.1 diagnostic completion work

The working tree started at `2986978` with uncommitted Phase 4 through 4.3
changes. The baseline aggregate check passed with 1,241 tests and four
Windows junction skips. This increment retains the 34 existing rule IDs
and adds RUN-006 and DOCK-005, for 36 rules across 12 categories.

The registry remains shared by CLI, SDK, and agent. Source reads continue
through the bounded diagnostic context. Findings use static evidence and
stay potential where deployment configuration can affect the result.

| Area                 | Work and disposition                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source imports       | Expanded native relative targets and deferred parser loading until source contains relevant syntax. General exports, aliases, and dev-only use remain open |
| Workspace membership | Added simple pnpm inclusion and exclusion globs and manifest package lists. Protocol aliases, version mismatches, and conflicting names remain open        |
| Python runtime       | Added stable numeric compound constraints and root GitHub Actions matrix correlation. Python startup checks and general PEP 440 syntax remain open         |
| Docker               | Added local Compose target validation. Artifact lineage and broader Compose network correlation remain open                                                |
| Outcomes             | Added per-rule observation counts and partial metadata while retaining existing status and result contracts                                                |
| Other relationships  | Environment provenance, proxy-to-app tracing, deployment artifacts, and a general shared relationship model remain open                                    |

The Python matcher represents a numeric image or CI prefix as a set of
possible stable releases. It warns only when that set has no intersection
with the supported constraints. It declines syntax it cannot interpret.
The CI check also requires evidence that the job uses the root project.

The new fixtures exercise healthy and broken runtime selections, ignored
unquoted CI versions, workspace exclusions, valid and missing Docker
targets, and read-only inputs. They serve as regression tests. The requested
independent benchmark of 60 scenarios and 100 expected findings was not
completed. No corpus-wide precision or recall result is claimed.

## Files

`python.ts` contains the Python constraint and CI logic. `deployment.ts`,
`source.ts`, and `rules.ts` update existing rule paths and registration.
Diagnostic contracts, orchestration, agent presentation and phrases,
integration tests, and the diagnostic guide were updated. No new dependency
was added. The existing renderer and CI workflow were retained.

Full Phase 4.3.1 acceptance and Phase 4.4 readiness remain open.

## Tests and coverage

The standalone and coverage runs each reported 1,252 passing tests across 59
files and four sandbox junction skips. The previous coverage figures are
from the Phase 4.3 report. The baseline check was rerun for this increment.

| Run                     | Statements | Branches | Functions |  Lines |
| ----------------------- | ---------: | -------: | --------: | -----: |
| Phase 4.3 global        |     92.06% |   81.07% |    94.72% | 93.67% |
| Phase 4.3.1 global      |     92.04% |   81.16% |    94.72% | 93.81% |
| Phase 4.3.1 diagnostics |     92.60% |   85.26% |    98.43% | 97.04% |

All four 80% thresholds passed. The 85% global branch target remains open.

The isolated lockfile install succeeded. All 39 targeted path and
configuration tests passed with zero skips outside the sandbox.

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

## Workspace results and timings

All four workspace reports were partial and returned zero findings and zero
files modified. DEP-005, ENV-001, and SEC-002 remained unavailable for Deplix,
ZipDrop root, and ZipDrop backend. The frontend returned only ENV-001 and
SEC-002 as unavailable. Declaration evidence and supplemental read limits
remain unresolved.

| Workspace        | Evaluated before → after |        Wall ms before |         Wall ms after |
| ---------------- | -----------------------: | --------------------: | --------------------: |
| Deplix           |                  18 → 18 | 1,824 / 1,941 / 2,009 | 1,590 / 1,778 / 2,034 |
| ZipDrop root     |                  23 → 24 | 2,073 / 2,251 / 2,705 | 2,083 / 2,190 / 2,283 |
| ZipDrop frontend |                  13 → 13 |                 1,903 |                 1,685 |
| ZipDrop backend  |                  12 → 12 |                 1,186 |                 1,276 |

Root timings show minimum, median, and maximum across five sequential fresh
processes per build. Subprojects were run once per build. Controlled fixture
timings and peak memory were not measured for this increment.

Human and JSON finding totals agreed. ZipDrop Git status was unchanged
before and after a separate read-only check.

## Package and terminal

The isolated tarball passed CLI help, version, scan, diagnosis, rule listing,
cross-file Python JSON evidence, SDK diagnosis, and strict TypeScript
consumer checks. The installed CLI displayed RUN-005 interactively and
restored the alternate screen on exit. A separate built-CLI Windows PTY
session exercised workspace and mode selection, conversational dependency
diagnosis, status, PgUp, and palette. It exited with code 0. The full terminal
resize and visual acceptance matrix remains unverified for this increment.

Changes remain uncommitted and remote CI is pending.
