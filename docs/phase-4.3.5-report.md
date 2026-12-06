# Phase 4.3.5 Docker and infrastructure intelligence

## Implemented

DOCK-006 traces literal artifact copies and startup paths through bounded Docker stages. It uses the scanner inventory and parsed instructions, the shared ownership resolver and the diagnostic relationship index. It follows named and numeric stage references, local stage inheritance, literal working directories and supported exec-form startup commands. Exact startup absence in a traced scratch filesystem and literal COPY exclusions have distinct evidence. The Dockerfile-specific ignore file takes precedence over the context ignore file. The resolver understands common literal and glob patterns and preserves uncertainty for unsupported patterns, external stages and arbitrary commands.

For supported Compose services the rule uses the service's build context, Dockerfile, named target and exec-form command. It preserves uncertainty for profiles, entrypoint overrides, mounts and inheritance outside the modeled subset. PROXY-002 now resolves a unique service alias on a shared network. Competing aliases, profiled services and unsupported network modes do not establish a static proxy destination. The existing database, network and security rules remain in the engine.

Artifact lineage is intentionally bounded. A COPY relationship records its originating local inventory file. It does not prove build execution or image availability. An observed startup script path does not prove its interpreter or dependencies are present. Arbitrary RUN commands can create or alter artifacts, and the rule leaves that evidence incomplete.

## Benchmarks

The separately frozen [infrastructure corpus](../benchmarks/diagnostics/infrastructure-v1/ground-truth.json) contains 40 artifact cases. Focused integration tests also exercise Compose-selected targets and Nginx service aliases, including disjoint networks and duplicate aliases. The corpus and historical annotations have separate hashes.

| Corpus                        | True positives | False positives | False negatives |
| ----------------------------- | -------------: | --------------: | --------------: |
| Original corrected 1.0.1      |            104 |               0 |               0 |
| Source 1.0.0                  |             11 |               0 |               0 |
| Source capability transitions |              1 |               0 |               0 |
| Environment 1.0.0             |              6 |               0 |               0 |
| Infrastructure 1.0.0 before   |              0 |               0 |              19 |
| Infrastructure 1.0.0 after    |             19 |               0 |               0 |

The two source transitions remain verified. Frozen ownership agreement stayed at 100%, with zero healthy false alarms. The historical 1.0.0 annotation gap still yields 103 matches and one surplus observation. The newer infrastructure corpus has 19 healthy cases, 19 broken cases and two uncertain cases. Healthy cases emitted zero findings. Precision and recall were both 100% on supported artifact cases. All six corpora matched across two normalized runs. [Infrastructure results](../benchmarks/diagnostics/phase-4.3.5-infrastructure.json)

## Workspace and performance validation

| Workspace        | Scanner inventory                                                                                                        | Infrastructure diagnostic result                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deplix           | Three one-stage Dockerfiles in test or visual review paths, one discovered service                                       | No production Docker artifact finding                                                                                                                                      |
| ZipDrop root     | One two-stage backend Dockerfile, two Compose files, three Compose service declarations and one declared Compose network | DOCK-003 could not inspect its Dockerfile evidence within the existing supplemental limits. DOCK-006 remains incomplete for unmodeled effective build or service behavior. |
| ZipDrop frontend | One discovered service and zero Dockerfiles                                                                              | No artifact rule applies                                                                                                                                                   |
| ZipDrop backend  | One two-stage Dockerfile, one discovered service and a MongoDB dependency                                                | DOCK-006 remains incomplete for unmodeled image contents and build behavior                                                                                                |

The scanner did not establish application listeners or database and proxy relationship edges in these four snapshots. MongoDB discovery is dependency evidence. Deplix's fixture Dockerfiles remained outside production diagnosis. A read-only probe of the run-local graph recorded zero resolved artifact edges in these production scans. The bounded resolver retained uncertainty where the effective build or local artifact could not be established. SEC-002 results retain the existing inspection limits. Human and JSON findings agreed, file snapshots matched and ZipDrop Git status remained clean.

The 13 ZipDrop backend ENV-001 findings kept their original IDs and potential certainty. Five refer to R2 or Supabase configuration. Eight concern LibreOffice and Python setup or local runtime checks. The evidence supports declaration review. It establishes neither a Docker connectivity failure nor a missing production secret.

| Workspace | Baseline wall-clock samples (ms)      | Updated wall-clock samples (ms)       | Median change | Sampled peak working set |
| --------- | ------------------------------------- | ------------------------------------- | ------------: | ------------------------ |
| Deplix    | 2,520 / 2,304 / 1,934 / 2,471 / 2,828 | 2,368 / 2,146 / 2,043 / 2,118 / 2,360 |        -13.2% | 143.4 to 141.7 MiB       |
| ZipDrop   | 3,531 / 3,345 / 3,238 / 3,315 / 3,658 | 3,526 / 3,495 / 3,281 / 3,325 / 3,498 |         +4.5% | 169.6 to 170.6 MiB       |

Timings include process startup and use five alternating fresh processes per build. Memory figures come from one separately sampled process per version and project. Neither median crossed the 15% investigation threshold. Phase 4.3.7 retains the cumulative source and environment inspection cost, repeated filesystem probes, and coverage limited by the 2 MiB supplemental budget and 512 KiB security reserve. No Docker commands or external services were used.

## Engineering validation

All nine requested npm commands passed, including the frozen benchmark, build and package dry run.

The final suite ran 1,415 passing tests and four sandbox junction skips. All four 80% coverage gates passed. Global coverage was 93.21% statements, 85.06% branches, 96.15% functions and 95.21% lines. The separate Windows boundary and configuration run passed all 39 tests. The isolated tarball passed a strict NodeNext TypeScript consumer, a packaged SDK artifact test, and the Windows ConPTY agent smoke test, including cached follow-ups, workspace switching, cancellation and recovery. The isolated package used local copies of its existing dependencies.

## Acceptance and readiness

Phase-wide acceptance remains open. The bounded artifact and proxy alias work is implemented. This increment does not complete application listener analysis, database connectivity and readiness expansion, Compose overlay and host-network modeling, Docker build-argument and runtime inheritance, or expanded infrastructure security. The new frozen corpus concentrates on artifact lineage and ignore precedence. Broader independent app-port, database and security benchmarks remain necessary for phase-wide acceptance. Phase 4.3.6 remains pending.
