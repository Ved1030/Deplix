# Phase 4.3.6.2 Final Lifecycle Intelligence Closure

## Acceptance decision

Phase 4.3.6 remains open and Phase 4.3.7 is not ready for handoff. The changes add a tested static pattern in each area. Material requested patterns remain, particularly dependency-group and worker traversal, native installation-to-invocation provenance, generated workspace ordering and the CI download-to-deployment chain.

## Capability matrix

| Area                   | Supported additions                                                                                                                                                                                                                                     | Remaining scope                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Python groups          | DEP-009 compares a direct startup import with recognized distributions in a supported uv development group, Poetry group or PEP 621 extra when the literal command excludes that group. Local modules and selected main declarations suppress findings. | General extras selection, setup.cfg, Node worker correlation and bounded traversal across the local import tree. Arbitrary requirements and marker evaluation remain uncertain. |
| Native runtime         | RUN-007 creates a contradiction edge from a literal startup source invocation when the selected local Docker stage's last filesystem-changing instruction explicitly removes that executable path. Four positive benchmark cases exercise that finding. | Installed executable mapping to source invocations, PATH and environment values, and broader mount and inherited runtime effects. No runtime availability was inferred.         |
| Workspace installation | DEP-008 resolves a unique literal npm, pnpm or Yarn workspace selector against the shared workspace package index and checks whether a production-only install excludes the selected build tool.                                                        | Local generated dependency ordering, TypeScript project reference artifacts, publication targets and cross-stage generated output.                                              |
| CI artifacts           | CI-002 evaluates named downloads across several explicitly required producers. A uniquely named upload resolves, an absent name is a contradiction, and duplicate producer names remain incomplete.                                                     | Finite matrix substitutions, download destinations, deployment consumers and path/ordering relationships after download.                                                        |

The separately frozen 42-scenario corpus retains its original annotation and checksum. Its revised version records the existing DOCK-006 incomplete result for four mounted executable controls without changing fixture content or the expected RUN-007 behavior.

## Windows memory investigation

The previous run captured V8 native allocation failures including Zone, NewSpace and HashMap initialization failures, plus a PowerShell System.OutOfMemoryException during concurrent validation. At the start of this investigation, Node reported 16,857,817,088 bytes of total host memory and 2,104,094,720 free. The measured default V8 heap limit was 4,345,298,944 bytes, and the probe process RSS was 41,705,472 bytes. Windows CIM was unavailable under the current sandbox. These are point-in-time measurements and do not establish peak memory or a retained-cache root cause. No heap, test worker, coverage or read-budget limit was increased.

## Benchmark and workspace evidence

The final 42-scenario version recovered 12 supported findings with zero false positives and false negatives, 100% ownership agreement, zero healthy false alarms and all six annotated incomplete outcomes matched. It recorded zero inspected writes and passed the benchmark's synthetic credential checks. Both new annotation versions matched their own paired normalized run.

| Rule                                | Expected findings recovered |
| ----------------------------------- | --------------------------: |
| DEP-009 Python groups               |                           4 |
| RUN-007 Executable path removals    |                           4 |
| DEP-008 Workspace install selection |                           3 |
| CI-002 Artifact producer selection  |                           1 |

Real workspace scans preserved unrelated finding IDs, human and JSON agreement, file hashes and ZipDrop Git status. All scans reported zero inspected file writes. Supplemental reads were 1,565,868 bytes for Deplix, 2,097,080 for ZipDrop root, 2,096,251 for its frontend and 889,464 for its backend. The root ZipDrop dependency assessment remained incomplete. The closure did not establish an explicit LibreOffice runtime path or prove workspace-generated artifact availability from these projects.

| Workspace | Baseline samples             | Closure samples              | Median before / after | Change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | -----: |
| Deplix    | 3537, 3339, 4020, 7549, 5807 | 2637, 3467, 4684, 5199, 2985 | 4020 / 3467           | −13.8% |
| ZipDrop   | 3064, 3281, 3225, 3126, 3057 | 3528, 3078, 3563, 3254, 6741 | 3126 / 3528           | +12.9% |

Times are milliseconds from five alternating fresh-process pairs. Neither median increased by more than 15%.

The graph probe established one Deplix expected-artifact edge and one installation edge, with BUILD-003 evaluated. The ZipDrop root, frontend and backend scopes established no new startup, native, install or expected-artifact edges under the selected contracts. The frontend Vercel declaration was inspected, and the standalone backend dependency assessment evaluated. The root dependency assessment recorded one budget refusal. This evidence leaves the requested ZipDrop worker, LibreOffice and generated backend artifact chains unresolved.

The isolated local tarball passed the strict NodeNext consumer, SDK checks and focused package CLI probes for the four new patterns. Windows path and junction tests passed all 39 cases. The packaged interactive agent completed diagnosis, cached follow-ups, cancellation, recovery, workspace switching and terminal resizing.

The endpoint probe separately verified a source-to-Dockerfile contradiction for the removed FFmpeg path, an installation contradiction for the selected workspace build, and a resolved CI artifact edge for the unique producer name. The CI edge is workflow-scoped and does not identify a deployment consumer path.

During concurrent verification, free physical memory fell to 790,421,504 bytes. It recovered to 1,357,705,216 bytes after the full test run completed. The full test run passed 1,942 tests with four skips. No allocator crash occurred in that run. These observations support memory pressure as a plausible contributor to the earlier failures, but do not separate host commit pressure from subprocess allocation behavior.

## Historical and engineering verification

Normalized output matched across all 21 historical corpus pairs and both new annotation pairs. Historical finding comparisons preserved the 41 original lifecycle findings, the 19 prior closure findings, and all three verified capability transitions.

The full coverage run passed 1,942 tests across 62 files with four skips. Coverage was 92.78% statements, 85.51% branches, 96.90% functions and 95.24% lines. The configured 80% gates and separate 85% global branch gate passed. The 86.03% branch recovery target remains open. Initial formatting ran while the new benchmark result had been copied into place and before it was formatted. Standalone formatting passed after formatting the artifact.

All nine requested commands ultimately passed, including the standalone format retry, combined check, build, package dry run and default diagnostics benchmark.
