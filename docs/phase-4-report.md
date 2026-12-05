# Phase 4 implementation report

## Status

Deplix has a working static diagnostic engine with 15 rules, CLI and SDK
entry points, and conversation commands. Full Phase 4 acceptance remains open.

| Milestone                    | Status                                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A. Foundation                | Implemented inventory reuse, rule registry, typed report, and isolated outcomes                                        |
| B. Application checks        | Implemented a subset for npm, Node.js, TypeScript, and environment declarations                                        |
| C. Infrastructure checks     | Implemented a subset for Compose, service ports, database and cache readiness commands, and reverse proxy targets      |
| D. Deployment and security   | Implemented a subset for four hosting platforms, GitHub Actions, public prefixes, and private key markers              |
| E. Diagnostic intelligence   | Implemented evidence, remediation, stable IDs, and same-file related findings. Cross-file causal analysis remains open |
| F. Integration               | Implemented CLI, SDK, and TUI command paths. Full interactive acceptance remains open                                  |
| G. Stabilization             | Automated coverage and package smoke checks passed. The clean dependency install and full terminal matrix remain open  |
| H. Documentation and closure | Documentation is updated. Acceptance remains open                                                                      |

## Repository and implementation

The starting working tree was clean at `2986978` (`CLI UI user fixed`).
The patch is uncommitted and uses the existing dependencies, CI definitions,
and coverage thresholds.

- `src/diagnostics/` contains the registry, rule implementations, context, runner, and report contracts.
- `src/scanner/orchestrator.ts` shares its internal inventory and parsed metadata with the runner.
- `src/agent/commands.ts`, `src/agent/session.ts`, `src/agent/diagnostics.ts`, `src/cli/router.ts`, and `src/cli/tui/view.ts` integrate the report with existing controls and rendering.
- `src/core/deplix.ts`, `src/index.ts`, and `src/types/diagnostics.ts` expose the API and categories.
- Tests include a new diagnostics fixture and updates to agent, CLI, and router coverage.
- README, CHANGELOG, CLI reference, architecture, and the diagnostic guide document the feature.

The engine reuses scanner discovery, parsing, application ownership,
cancellation, workspace path validation, and secret redaction. Supplemental
reads are bounded. Rules constrain findings to literal values and known formats
where possible. For example, computed Compose paths and Node.js version ranges
are excluded from the corresponding literal checks. The SDK fixture verifies
each shipped rule, stable findings, filtering, sanitized errors, cancellation,
and byte-for-byte preservation of its inputs. Synthetic secret material is
absent from serialized results.

The [diagnostic guide](diagnostics.md) lists the implemented rules and
technologies, applicability, severity, confidence, evidence, categories,
commands, SDK, JSON schema, and exit semantics.

## Workspace verification

| Workspace | Exit | Report  | Findings                    | Evaluated / unavailable / skipped | Files inspected | Scan / total     |
| --------- | ---: | ------- | --------------------------- | --------------------------------- | --------------: | ---------------- |
| Deplix    |    0 | Partial | 1 potential SEC-001 warning | 12 / 2 / 1                        |             170 | 426 / 519 ms     |
| ZipDrop   |    0 | Partial | 0                           | 12 / 2 / 1                        |             413 | 1,774 / 1,974 ms |

Both runs reported zero files modified. These are single local timing
observations. The ZipDrop repository status command was blocked by workspace
permissions, so its Git status was unavailable for independent comparison.
The Deplix warning points to a synthetic public-prefixed name in the new
diagnostic regression fixture.

The ZipDrop frontend and backend directories also returned partial reports
with no findings and exit code 0. A combined backend application and Docker
category filter completed both applicable checks and returned no findings.

## Validation

The baseline check reported 1,202 passing tests and four skipped junction tests.
Baseline coverage was measured from a clean archive of the starting commit
using the workspace's installed development dependencies.

The implementation coverage run reported 1,212 passing tests across 59 files,
with four platform junction skips. All configured thresholds passed.

| Run      | Statements | Branches | Functions |  Lines |
| -------- | ---------: | -------: | --------: | -----: |
| Baseline |     93.28% |   82.37% |    95.52% | 94.38% |
| Phase 4  |     92.05% |   80.96% |    94.31% | 93.36% |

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

The local `deplix-0.1.0.tgz` installed into a fresh temporary project.
Its executable reported version 0.1.0 and displayed help. Scan, diagnosis,
and rule listing returned valid JSON. The public SDK returned a complete report,
and a strict TypeScript consumer compiled using the installed declarations.
A fresh directory passed `npm ci` with the existing lockfile after fetching a
dependency missing from the local cache.

The built CLI was exercised at 80×24 in a Windows PTY. The workspace and mode
selectors opened, natural-language diagnosis rendered its results, cached issues
and an explanation rendered, and the rule catalog followed. A second session
verified severity filters, recommendations, workspace switching and cache
invalidation, Ctrl+C cancellation and recovery, and local tools in Advanced AI
mode. Both sessions restored the alternate screen and exited with code 0.
The isolated package also started and showed rules in a PTY. Manual resizing
and scroll controls remain unverified.

Remote CI for the uncommitted changes is unverified.

## Remaining acceptance work

The catalog covers a subset of the requested checks. Broader dependency and
runtime analysis, Dockerfile and Compose validation, deployment configuration
coverage, security patterns, and cross-file correlation remain open. The
diagnostic report distinguishes static evidence from potential issues.
Live infrastructure, environment provisioning, and external service state
remain outside the scope of static verification.

The Phase 4 acceptance criteria have outstanding items. Phase 5 readiness
has not been established.
