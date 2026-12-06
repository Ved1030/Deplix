# Phase 4.3.6.1 Application Lifecycle Intelligence Closure

## Acceptance decision

Phase 4.3.6 remains open. Phase 4.3.7 is not ready for handoff. This change extends the supported lifecycle rules and resolves the output shape in Deplix's tsup configuration. Python group selection, end-to-end runtime executable provenance, workspace deployment ordering and broader artifact producer selection remain material gaps.

## Capability matrix

| Existing rule | Added static scope                                                                                                                                                                                                                                                                                                 | Remaining scope                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEP-009       | Four known Python import-to-distribution families under an explicit literal pip no-dependencies installation and Python startup contract. Bounded nested requirements, local modules and namespace folders are recognized. Indented optional imports and unknown mappings produce no missing-distribution finding. | Poetry, uv and setup.cfg groups, group exclusion, source-linked Node worker import selection and complex Python environments.                        |
| RUN-007       | Positive record of recognized final Dockerfile stage executables from literal package installs, inherited stages and selected explicit COPY forms. Unknown shell steps and PATH overrides invalidate the modeled evidence.                                                                                         | Effective Compose stage overrides, environment-configured executable paths and correlation of invocations with those stage records.                  |
| BUILD-003     | Bounded tsup defineConfig object arrays, literal named entries, constant spreads and ESM/CommonJS extensions under the selected package type. The restricted charset callback in Deplix is inspected without execution.                                                                                            | General output extension callbacks, publication target mapping, TypeScript reference graphs and generated artifact propagation across Docker stages. |
| DEP-008       | Literal Corepack manager and version selections are compared with the selected package manifest.                                                                                                                                                                                                                   | Workspace selectors, installation ordering and local dependency build ordering.                                                                      |
| CI-002        | Adjacent explicit build and upload declarations can establish a supported output-directory contradiction without requiring generated artifacts in the source tree.                                                                                                                                                 | Download consumer paths, matrix expressions and selection among multiple producer jobs.                                                              |

The changes preserve the existing rule IDs, ownership model, parser caches, read budget and security reserve. No inspected code, build, package manager, workflow or executable was run.

## Frozen annotations

Three annotation versions retain separate hashes. The initial run exposed a fixture omission. The tsup projects imported tsup but did not declare it, which correctly triggered DEP-005. Version 1.0.1 adds the missing declarations and native provenance fixtures. DOCK-006 classified the executable-copy fixture as incomplete. Version 1.0.2 explicitly records that existing outcome while integration tests independently verify the positive native provenance edge.

## Closure benchmark

The final 66-scenario corpus matched 19 supported findings, with zero false positives, false negatives, healthy false alarms or credential canary leaks. Ownership agreement was 100%. All five annotated incomplete outcomes matched. Its paired normalized outputs matched and inspected file hashes were stable.

| Rule      | True positives | False positives | False negatives |
| --------- | -------------: | --------------: | --------------: |
| BUILD-003 |              5 |               0 |               0 |
| CI-002    |              4 |               0 |               0 |
| DEP-008   |              6 |               0 |               0 |
| DEP-009   |              4 |               0 |               0 |

The native scenarios also test positive and absent runtime-stage relationship evidence through the integration harness.

## Real-workspace comparison

| Scope            | Supplemental bytes | Lifecycle findings |
| ---------------- | -----------------: | -----------------: |
| Deplix           |          1,557,604 |                  0 |
| ZipDrop root     |          2,097,080 |                  0 |
| ZipDrop frontend |          2,096,251 |                  0 |
| ZipDrop backend  |            889,464 |                  0 |

The baseline and current builds agreed on unrelated finding IDs. Human and JSON output agreed, and read-only verification confirmed stable inspected file hashes and ZipDrop Git status. Root-level ZipDrop dependency assessment still exhausted the shared budget. The run did not establish a concrete LibreOffice executable path for the deployed backend.

| Workspace | Phase 4.3.6 samples          | Closure samples              | Median before / after | Change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | -----: |
| Deplix    | 2458, 6356, 2437, 2614, 2618 | 2444, 3093, 2694, 2457, 2461 | 2614 / 2461           |  −5.9% |
| ZipDrop   | 2970, 3381, 2866, 2836, 2751 | 3301, 3107, 3005, 2541, 2952 | 2866 / 3005           |  +4.8% |

Five alternating fresh-process pairs were measured in milliseconds for each workspace. Neither median increased by more than 15%.

## Regression and engineering verification

Paired normalized results matched for all 18 historical variants and all three closure annotation versions. The historical finding arrays matched the Phase 4.3.6 baseline, preserving all 41 lifecycle findings and three verified transitions.

The combined check and full coverage run passed 1,900 tests with four skipped. Global coverage was 92.63% statements, 85.28% branches, 96.87% functions and 95.11% lines. This cleared the mandatory thresholds. Branch coverage remained below the 86.03% recovery target. Initial standalone lint and test invocations encountered Windows memory failures. The standalone lint retry and the lint and test steps in the combined check passed. Typecheck, formatting, build and the default diagnostics benchmark passed. The package dry run passed after retrying a Windows memory failure.

The isolated local tarball passed lifecycle CLI probes, the SDK, a strict NodeNext TypeScript consumer and the interactive Windows pseudoconsole checks. The 39 Windows path and junction tests passed.
