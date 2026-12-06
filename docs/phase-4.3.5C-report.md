# Phase 4.3.5C Database and Service Readiness Intelligence

## Acceptance decision

The supported Compose database and service readiness checks pass their independent accuracy benchmark. Full Phase 4.3.5C acceptance remains open. Application client initialization and environment provenance are not yet correlated with database relationships, and several requested static provisioning cases remain outside the implementation. Phase 4.3.5D is not ready for handoff under the requested acceptance criteria.

## Capability matrix

| Capability                                                  | Evidence and coverage                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Local PostgreSQL, MySQL, MariaDB, MongoDB, Redis and Valkey | DB-003 compares inline Compose endpoints with recognized image families, selected services, shared-network aliases and standard container listener ports. Port inference is suppressed when visible overrides make the listener uncertain.                                                                               |
| Published ports, loopback and network isolation             | DB-002 retains its existing environment-file published-port check. DB-003 checks inline container destinations and only flags loopback when a unique same-family dependency is declared. Isolation requires explicit disjoint local bridge networks.                                                                     |
| Literal configuration                                       | Supported single-host URIs and common PG, MySQL, Mongo and Redis host/port pairs. Checks cover explicit incompatible protocols and malformed literal endpoints. Credentials are excluded from findings and relationship fields.                                                                                          |
| SQLite, Supabase and external services                      | File, SQLite, HTTPS and MongoDB SRV endpoints are excluded from local TCP comparisons. Dynamic references, unknown overrides and ambiguous aliases can produce incomplete assessments. On-disk SQLite configuration and externally managed service provisioning remain outside the new rules.                            |
| Compose readiness                                           | DB-004 distinguishes started, healthy and successful completion conditions. It checks required inactive profile dependencies, disabled or absent database healthchecks, supported literal exec probes and bounded dependency cycles. The absence of a Compose healthcheck is a potential issue where health is required. |
| Healthcheck commands                                        | Literal exec-form pg_isready, mysqladmin, mongosh and redis-cli commands support family and explicit port checks. Arbitrary shell expressions, host overrides and runtime probes remain outside this analysis.                                                                                                           |
| Application and provisioning                                | Client initialization, ownership inferred from application source, expanded environment provenance, multi-host target evaluation, database name and authentication mismatches, provably required connection settings and migration ordering remain open static work.                                                     |
| Runtime verification                                        | Connectivity, authentication, database availability, migration execution and runtime health inspection belong to Phase 7. No inspected code, healthchecks or Docker commands were executed.                                                                                                                              |

The engine now exposes 41 rules, four in the database category. DB-001 and DB-002 retain their prior behavior. DB-003 and DB-004 add run-local database, cache, readiness and healthcheck relationships through the shared Compose and ownership model. The new checks read parsed declarations and introduce no supplemental filesystem reads. The 2 MiB supplemental budget and 512 KiB security reserve remain in force.

## Independent benchmark

The 54-scenario database corpus was frozen before evaluation, with 34 broken scenarios, 19 healthy scenarios and one annotated incomplete outcome. The previous Phase 4.3.5B.1 executable recovered 0 of the 34 new findings. The new implementation recovered all 34, comprising 21 DB-003 findings and 13 DB-004 findings. Precision, recall and ownership agreement were 100%. The corpus recorded zero false positives, healthy false alarms, healthy incomplete outcomes, credential canary leaks or inspected file modifications. The annotated incomplete outcome matched. The benchmark describes the implemented subset rather than accuracy across the remaining static work.

| Corpus                     | Scenarios | Supported true positives | False positives | False negatives |
| -------------------------- | --------: | -----------------------: | --------------: | --------------: |
| Frozen                     |        96 |                      104 |               0 |               0 |
| Historical initial scoring |        96 |                      103 |               1 |               0 |
| Source                     |        33 |                       11 |               0 |               0 |
| Source transitions         |         2 |                        1 |               0 |               0 |
| Environment                |        33 |                        6 |               0 |               0 |
| Infrastructure             |        40 |                       19 |               0 |               0 |
| Networking                 |        40 |                       25 |               0 |               0 |
| Networking closure initial |        30 |                       12 |               0 |               0 |
| Networking closure         |        38 |                       16 |               0 |               0 |
| Database                   |        54 |                       34 |               0 |               0 |

Normalized output matched across the two runs per corpus. The supported scoring breakdowns reconciled with their aggregate totals. The published historical finding arrays matched the current arrays for frozen, source, source transitions, environment, infrastructure, networking and networking closure. The exports-gap finding transition and React alias no-finding transition both matched. The original scoring variant still counts the exports-gap finding as one false positive because it predates the verified transition. Its 143/144 completeness result retains the previously documented React alias difference: DEP-005 now evaluates the scenario and emits no finding.

## Real workspaces

| Workspace        | Overall assessment | Files inspected | Database findings | Database / cache / readiness / healthcheck relationships |
| ---------------- | ------------------ | --------------: | ----------------: | -------------------------------------------------------- |
| Deplix           | Partial            |             210 |                 0 | 0 / 0 / 0 / 0                                            |
| ZipDrop root     | Partial            |             410 |                 0 | 0 / 0 / 0 / 0                                            |
| ZipDrop frontend | Partial            |             293 |                 0 | 0 / 0 / 0 / 0                                            |
| ZipDrop backend  | Partial            |              78 |                 0 | 0 / 0 / 0 / 0                                            |

DB-001 evaluated at Deplix and ZipDrop root without findings. DB-002 through DB-004 skipped there, and all four rules skipped in both ZipDrop subprojects. No database applicability or incomplete database outcome was established from the inspected declarations. ZipDrop's backend dependency alone does not establish an active connection. Overall partial status matched the baseline. Human summaries were consistent with structured reports and unrelated finding IDs were preserved. Scans made zero inspected file modifications.

## Performance

Five alternating fresh-process samples were collected per build and workspace. Times are milliseconds.

| Workspace | Phase 4.3.5B.1 samples       | Phase 4.3.5C samples         | Median before / after | Median change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | ------------: |
| Deplix    | 2749, 2414, 2692, 2448, 2020 | 1990, 2235, 2313, 1825, 1866 | 2448 / 1990           |        −18.7% |
| ZipDrop   | 2666, 3093, 3118, 2582, 2931 | 2698, 3165, 2866, 2701, 2819 | 2931 / 2819           |         −3.8% |

Neither workspace showed a median regression above 15%. These samples represent end-to-end diagnostic runs and do not isolate the new rules' cost.

## Packaged and Windows verification

The isolated tarball passed the CLI version check, SDK diagnostics and a strict TypeScript consumer. The Windows junction suite passed 39 tests. The packaged interactive agent was checked in a Windows pseudoconsole at 160×45 and 100×26, including diagnosis and follow-up, cancellation and recovery, workspace switching and cache invalidation, resize and exit.

## Tests and coverage

The full suite and coverage run passed 1,578 tests across 62 files, with four skips. Global coverage reached 93.11% statements, 85.58% branches, 96.39% functions and 95.34% lines. The new database readiness module reached 90.04% branch coverage. The configured 80% quality gates and the separate 85% global branch target passed.

| Check                           | Result |
| ------------------------------- | ------ |
| `npm run typecheck`             | Passed |
| `npm run lint`                  | Passed |
| `npm run format:check`          | Passed |
| `npm run test`                  | Passed |
| `npm run test:coverage`         | Passed |
| `npm run check`                 | Passed |
| `npm run build`                 | Passed |
| `npm pack --dry-run`            | Passed |
| `npm run benchmark:diagnostics` | Passed |
