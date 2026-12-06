# Phase 4.3.6 Advanced Build, Python and Deployment Intelligence

## Acceptance decision

Phase 4.3.6 remains open for its full requested scope. Phase 4.3.7 is not ready for handoff. The implemented lifecycle checks and the separate Gunicorn transition are ready for review. Python distribution-to-import and dependency-group correlation, native executable provenance across image stages, and broader workflow artifact validation remain material open work.

## Capability matrix

| Area                         | Implemented static scope                                                                                                                                                                                                                                                                                 | Remaining scope                                                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Build and artifact contracts | BUILD-003 follows bounded literal script aliases and compares supported TypeScript, Next.js, Vite, tsup and esbuild output with explicit startup and publish paths. Literal local TypeScript extends is bounded and owner-scoped. Expected generated files do not need to exist for a matching contract. | Broader TypeScript project graphs and module consistency, richer bundler config, working-directory chains and multi-stage generated outputs. |
| Package installation         | DEP-008 compares explicit npm, pnpm, Yarn and Bun commands with a declared manager, matching immutable lockfile and tools placed in development dependencies. It supports simple platform and GitHub Actions command sequences.                                                                          | Exact manager runtime selection, Corepack, workspace filters and installation/build ordering.                                                |
| Python requirements          | DEP-009 follows bounded requirements includes, semantically protects unsupported markers and checks supported PEP 621 and dependency list shapes. Historical Python version checks remain active.                                                                                                        | Poetry, uv and setup.cfg interoperability, explicit group exclusion, and reliable distribution-to-import mapping.                            |
| Python startup               | APP-003 resolves supported Gunicorn, Uvicorn, Python module and script declarations, including literal chdir, app-dir, factory and recognized framework interfaces. Docker, supported platform configuration and Procfile can establish startup declarations.                                            | Conditional exports, arbitrary factories, customized import search paths and platform defaults.                                              |
| Native tools and workers     | RUN-007 recognizes bounded Python subprocess and Node child-process invocations with explicit project-relative executable or worker paths. PATH-provided executables remain uncertain.                                                                                                                   | System package installation, executable propagation across Docker stages and environment-provided tool provenance.                           |
| Deployment platforms         | Reads supported literal declarations in Vercel, Render, Railway, Netlify and Nixpacks alongside Procfile and Docker startup evidence.                                                                                                                                                                    | Broader platform-specific schema, environment requirements and external deployment precedence.                                               |
| CI/CD                        | CI-002 checks explicit literal working directories and named downloads against uploads in a single declared producer job. Existing version and missing-script checks remain active.                                                                                                                      | Artifact path producibility, matrix-dependent artifacts, multiple producers and explicit deployment ordering.                                |

Six rule IDs extend the catalog while preserving all 44 previous IDs. Installation, startup-entry and expected artifact relationships use the run-local index and existing ownership and read limits. No inspected code, workflow, package manager, build or native tool was executed.

## Benchmarks

The lifecycle corpus contains 80 separately frozen scenarios. It recovered all 41 supported findings, with zero false positives or false negatives, 100% ownership agreement, zero healthy false alarms and all five annotated incomplete outcomes matched. Credential canary and zero-write checks passed. Normalized output matched across paired runs of all 18 variants.

The Python startup transition uses the original Gunicorn fixture and a separate frozen annotation. It recovered APP-003 at the original Dockerfile, with root ownership and potential certainty. The original fixture and historical ground-truth files were preserved. The two older transitions still match. All 16 historical variants preserved their existing finding records, including the expected pre-existing score differences on initial annotation versions. The newly verified Gunicorn finding is visible in the historical fixture run through the separate transition assessment.

## Real-workspace and performance validation

| Workspace        | New lifecycle findings | Supplemental bytes | Startup / artifact / installation edges |
| ---------------- | ---------------------: | -----------------: | --------------------------------------- |
| Deplix           |                      0 |          1,542,163 | 0 / 0 / 1                               |
| ZipDrop root     |                      0 |          2,097,080 | 0 / 0 / 0                               |
| ZipDrop frontend |                      0 |          2,096,251 | 0 / 0 / 0                               |
| ZipDrop backend  |                      0 |            889,464 | 0 / 0 / 0                               |

Deplix's manifest and workflow produced one installation relationship. Its tsup configuration exceeded the supported literal output shape, and BUILD-003 remained incomplete. The scanner recognized two Dockerfile entries in the Deplix inventory. ZipDrop root exposed one Dockerfile, a backend requirements file, and Vercel, Railway and Nixpacks declarations. The root requirements assessment exhausted the remaining shared read budget. The backend-only scan inspected its requirements successfully. The standalone frontend Vercel declaration did not establish a conflicting build or publish contract. An independent source inventory located LibreOffice references in the backend worker and a converter. The lifecycle rule does not establish production availability for those executables.

All four scopes preserved unrelated finding IDs. Human and JSON findings agreed. File hashes and ZipDrop Git status were unchanged during the read-only comparison, and each scan reported zero inspected file modifications.

| Workspace | Phase 4.3.5D samples         | Phase 4.3.6 samples          | Median before / after | Change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | -----: |
| Deplix    | 2517, 1990, 3212, 2739, 2519 | 2592, 2686, 2666, 2529, 2666 | 2519 / 2666           |  +5.8% |
| ZipDrop   | 2915, 3205, 3056, 3233, 3181 | 3433, 3316, 3157, 3039, 3253 | 3181 / 3253           |  +2.3% |

Times are milliseconds from five alternating fresh-process pairs. Neither median exceeded the 15% investigation threshold.

## Packaged and Windows verification

The locally built tarball passed the CLI version probe, SDK checks and a strict NodeNext TypeScript consumer. All 39 Windows path and junction tests passed. Packaged interactive diagnosis, cached follow-ups, cancellation and recovery, workspace switching, resizing and exit were exercised in a Windows pseudoconsole.

## Engineering checks

All nine requested commands passed on their successful runs. The first lint invocation caught an inline TypeScript type import. After correction, standalone lint and the lint step in npm run check passed. The final coverage run passed 1,828 tests across 62 files with four skips. Coverage was 92.71% statements, 85.47% branches, 96.84% functions and 95.17% lines. Branch coverage clears the 85% requirement and is 0.56 percentage points below the Phase 4.3.5D baseline. The configured 80% gates passed.

| Command                       | Result          |
| ----------------------------- | --------------- |
| npm run typecheck             | Passed          |
| npm run lint                  | Passed on rerun |
| npm run format:check          | Passed          |
| npm run test                  | Passed          |
| npm run test:coverage         | Passed          |
| npm run check                 | Passed          |
| npm run build                 | Passed          |
| npm pack --dry-run            | Passed          |
| npm run benchmark:diagnostics | Passed          |
