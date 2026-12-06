# Phase 4.3.4A diagnostic ownership report

## Root causes and resolution

Application discovery inventories workspace members independently of the root manifest. Diagnostics previously treated the scanner's application list as its entire ownership universe. A coordinator absent from that list had no owner, even when the inspected artifact clearly belonged to the workspace. The two affected fixtures contain an executable member and root coordination declarations. A literal service context can point to that root boundary without establishing an executable root application.

The run-local diagnostic context now indexes discovered applications and inspected manifest boundaries and caches file-to-boundary resolution. The nearest boundary owns nested files. Manifest-only packages have a path identity and scanner-discovered packages retain their existing identity where unique. Workspace-relative paths normalize slash direction and retain case. Duplicate names require an unambiguous ID or path. An executable root can coexist with nested applications when local startup evidence establishes it. Workspace-managed lockfiles, shared infrastructure and referenced project configuration retain workspace ownership.

The structured SDK and JSON fields `ownership` and `serviceOwnership` are additive. A known boundary has a kind, ID and POSIX relative path. Other results use `ambiguous` or `unresolved`. The legacy `application` field remains the boundary selector; `root` can identify workspace ownership or an executable root, and the structured kind distinguishes them. The service target uses the rule's explicit application reference or a literal Compose context tied to the cited service. Related Compose documents with conflicting provenance retain ambiguity. Image-only, missing and unsupported contexts can leave the target unresolved while the configuration itself has a known owner. Neither a bare service name nor a shared source location establishes an application-to-service link.

CLI and SDK application selectors accept the boundary ID and relative path. Fresh diagnosis also accepts a unique discovered or manifest name. Cached follow-ups accept IDs and paths and present ownership and service content in the existing report. The CLI has no dedicated service selector. Service attribution is available through each finding's existing `service` field and the additive target metadata. The report schema version and finding IDs are unchanged.

## Original mismatches

| Scenario          | Rule      | Location            | Resolved boundary and service                              |
| ----------------- | --------- | ------------------- | ---------------------------------------------------------- |
| workspace-upgrade | DEP-001   | `package-lock.json` | Workspace root                                             |
| workspace-upgrade | DEP-002   | `package.json`      | Workspace root                                             |
| workspace-upgrade | BUILD-001 | `tsconfig.json`     | Workspace root                                             |
| workspace-upgrade | DOCK-004  | `compose.yaml`      | Workspace root for api build context                       |
| workspace-upgrade | PROXY-001 | `nginx.conf`        | Workspace root                                             |
| workspace-build   | BUILD-002 | `package.json`      | Workspace root                                             |
| workspace-build   | ENV-002   | `compose.yaml`      | Workspace root for worker configuration; target unresolved |
| workspace-build   | ENV-003   | `entry.mjs`         | Workspace root for api's declared context                  |
| workspace-build   | NET-001   | `compose.yaml`      | Workspace root for api build context                       |
| workspace-build   | PROXY-001 | `nginx.conf`        | Workspace root                                             |

All 36 rules go through shared finding construction. The focused rules retain their original checks, statuses, locations, evidence, severity, certainty and grouping. The other rules retain their original IDs and use the same ownership resolver. All 94 previously strict-matched findings kept their IDs and continued to match.

## Benchmark and evaluator

Strict maximum matching was unchanged. The old evaluator independently paired findings a second time by rule and location or ownership. In migration-review, two correct DOCK-004 observations share a file but refer to distinct services. Weak matching could swap both observations while strict matching kept them correct. The historical machine report therefore measured service agreement at 98.08% and combined ownership at 88.46%. The narrative's 100% service agreement did not describe that report. An independent evaluator test reproduces this pattern. Agreement now preserves strict pairs and explains only unmatched observations using weak alignment. Correcting that calculation alone removes the two service swaps and leaves the ten application mismatches and strict accuracy unchanged.

| Metric                          | Historical 1.0.1 | Updated 1.0.1 |
| ------------------------------- | ---------------: | ------------: |
| True positives                  |               94 |           104 |
| False positives                 |               10 |             0 |
| False negatives                 |               10 |             0 |
| Precision                       |           90.38% |          100% |
| Recall                          |           90.38% |          100% |
| F1                              |           90.38% |          100% |
| Application ownership agreement |           90.38% |          100% |
| Service agreement               |           98.08% |          100% |
| Combined ownership agreement    |           88.46% |          100% |
| Healthy false alarms            |             0/36 |          0/36 |
| Annotated rule outcomes         |          144/144 |       144/144 |

Development improved from 60 TP, 10 FP and 10 FN to 70 TP, 0 FP and 0 FN. Reserved remained 34 TP, 0 FP and 0 FN. Two complete runs agreed after removing only scenario durations. Version 1.0.0 reproduced 103 TP, one FP and zero FN. Its surplus is the already documented migration-review observation first annotated in 1.0.1. Both historical versions and hashes are intact. Seven scenarios remain partial, including one healthy scenario. Neither unsupported capability gap was detected.

The benchmark verified fixture file bytes and paths and checked serialized output for synthetic secret markers. No fixture was modified and no marker leaked. The new [machine-readable results](../benchmarks/diagnostics/phase-4.3.4A.json) include both ownership fields. The independent ownership regression scenarios are versioned separately from the frozen accuracy corpus. They cover executable and coordinator roots, nested and overlapping manifests, duplicate names, shared infrastructure and locks, multiple services targeting one application, Windows path selectors, ambiguous and unresolved targets, and concurrent independent SDK instances. Existing agent tests exercise cache invalidation on workspace change, cancellation, and recovery.

## Validation

| Command                         | Result                                 |
| ------------------------------- | -------------------------------------- |
| `npm run typecheck`             | Passed                                 |
| `npm run lint`                  | Passed                                 |
| `npm run format:check`          | Passed                                 |
| `npm run test`                  | 1,281 passed, 4 sandbox junction skips |
| `npm run test:coverage`         | Passed all 80% gates                   |
| `npm run check`                 | Passed                                 |
| `npm run build`                 | Passed                                 |
| `npm pack --dry-run`            | Passed; excluded benchmark artifacts   |
| `npm run benchmark:diagnostics` | 104 TP, 0 FP, 0 FN                     |

The separate Windows path and configuration suite passed all 39 tests outside the sandbox, including the skipped junction cases. Global coverage was 93.24% statements, 84.14% branches, 96.19% functions and 95.04% lines. Global branch coverage rose from 84.06%. Diagnostic coverage was 93.38% statements, 88.60% branches, 98.95% functions and 97.26% lines. The shared relationship index retained 100% statement, function and line coverage and 85.71% branch coverage.

## Real workspaces and performance

| Workspace        | Status  | Checks evaluated | Files inspected | Findings | Baseline / updated CLI time |
| ---------------- | ------- | ---------------: | --------------: | -------: | --------------------------: |
| Deplix           | Partial |               19 |             180 |        1 |            1,454 / 1,652 ms |
| ZipDrop          | Partial |               24 |             410 |        0 |            2,102 / 1,857 ms |
| ZipDrop/frontend | Partial |               12 |             293 |        0 |            1,490 / 1,483 ms |
| ZipDrop/backend  | Partial |               12 |              78 |        0 |            1,213 / 1,226 ms |

Human-readable and JSON finding counts and IDs agreed, and Deplix's emitted finding was attributed to the executable root. The three ZipDrop inspections produced no findings, so service ownership was verified in the frozen and independent fixtures. All four workspaces retained their baseline partial status, including unavailable DEP-005, ENV-001 and SEC-002 checks. Every report recorded zero modifications. A before-and-after hash of tracked and nonignored file paths and contents agreed for both repositories. ZipDrop Git status was clean before and after diagnosis.

Performance includes process startup, discovery, diagnosis and JSON rendering on Windows with Node.js 22.17.1. Five baseline and five updated fresh processes ran sequentially for each project, alternating builds.

| Workspace | Baseline samples (ms)                 | Updated samples (ms)                  | Median (ms)    | Change |
| --------- | ------------------------------------- | ------------------------------------- | -------------- | -----: |
| Deplix    | 1,433 / 1,463 / 1,455 / 1,502 / 1,546 | 1,524 / 1,464 / 1,455 / 1,491 / 1,627 | 1,463 to 1,491 |  +1.9% |
| ZipDrop   | 2,127 / 1,892 / 2,047 / 2,041 / 1,887 | 2,299 / 2,233 / 1,815 / 2,197 / 1,807 | 2,041 to 2,197 |  +7.6% |

Both median changes stayed below the 15% investigation threshold.

## Package, security and acceptance

A local `deplix@0.1.0` tarball was unpacked in an isolated consumer. The offline registry cache lacked a dependency, so the consumer used local copies of the repository's installed dependency versions. The strict TypeScript consumer compiled with NodeNext, exact optional property types and unchecked indexed access enabled. The SDK returned structured workspace ownership, honored the application selector and returned a cancelled status for an aborted diagnosis. The packaged binary reported version 0.1.0. Its interactive agent ran in Windows ConPTY. Diagnosis, cached ownership follow-ups and explanations, cancellation, recovery, workspace switching, cache invalidation, fresh diagnosis, resizing and exit passed.

The scanner continues to select the same supported Compose documents. Remote or interpolated deployment references and unproven startup targets remain unresolved. The scanner and diagnostics retain their read-only limits, cancellation, parser reuse, 2 MiB supplemental budget and 512 KiB security reserve. No runtime dependencies or CI workflows changed. The six-environment remote matrix remains pending.

Phase 4.3.4A meets local acceptance on the frozen supported corpus and the independent regressions. Phase 4.3.4B is ready for separate authorization. Work remains uncommitted and unpublished.
