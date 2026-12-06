# Phase 4.3.5D Infrastructure Security Intelligence

## Acceptance decision

Accept Phase 4.3.5D for the supported static scope below. Phase 4.3.6 is ready for handoff. Runtime vulnerability confirmation, firewall reachability, live credential validation and arbitrary dynamic configuration are outside this acceptance.

## Capability matrix

| Rule    | Supported static assessment                                                                                                                                                                                                                                                    | Boundary                                                                                                                                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-001 | Sensitive public environment references and credential-shaped literals in static Next.js client-build mappings.                                                                                                                                                                | Public identifiers and supported placeholders alone do not establish credential exposure.                                                                                                                               |
| SEC-002 | Existing private-key markers, recognized credential formats and sensitive literals in Docker ARG and ENV, Compose environment and build settings, credential-bearing URLs, literal build ARG retention and explicit final-stage secret file copies.                            | Dynamic build scripts, broad COPY contexts, unusual encodings and arbitrary files are outside the supported source patterns. Managed secret references and BuildKit secret-mount declarations alone produce no warning. |
| SEC-003 | Active effective Compose privilege, Docker socket mounts including read-only mounts, selected sensitive host mounts, capabilities, unconfined profiles, host PID and IPC, selected devices and contradictory privilege declarations.                                           | Profile ambiguity retains an incomplete outcome when a supported risk depends on it. A privilege warning identifies the grant, including when an operator deliberately configured it.                                   |
| SEC-004 | Explicit root execution in the selected local Docker stage, including inherited USER and supported Compose overrides. Read-only root filesystems provide context.                                                                                                              | External image metadata and the UID of arbitrary named users remain unknown. Omission of USER produces no root finding.                                                                                                 |
| SEC-005 | Explicit all-interface publication of recognized standard database, cache and administration listeners. Recognizes Postgres trust and MySQL empty-password declarations for supported fresh temporary data paths, MongoDB noauth and Redis or Valkey protected-mode overrides. | An omitted host address depends on effective Docker network or daemon defaults. Persisted authentication and runtime reachability require additional evidence.                                                          |
| SEC-006 | Mounted Nginx HTTPS upstream verification, obsolete TLS protocols, literal authentication overrides and access-policy ordering, plus direct sensitive upstream exposure with an explicit unrestricted host bind.                                                               | Dynamic upstreams, external includes, complex access rules and external TLS termination remain outside the resolved subset.                                                                                             |

All 41 existing rule IDs remain available. SEC-004 through SEC-006 cover distinct execution, exposure and proxy security categories. Security warnings use potential certainty and fixed evidence descriptions. Service and application ownership use the existing diagnostic resolver. The shared relationship index records security evidence using redacted locations and fixed rule selectors. The scanner preserves the 2 MiB supplemental budget, 512 KiB security reserve, 64 KiB ordinary cap and 192 KiB explicit startup-file exception. Larger files accepted by the startup exception are eligible for the same private-key checks.

## Independent benchmark

The separate security corpus contains 80 scenarios. Version 1.0.0 was frozen before its first evaluation and remains available. Version 1.0.1 annotates the existing ENV-001 incomplete result for a deliberately runtime-supplied Compose credential. The fixture and all security expectations are identical. No earlier ground truth or evaluator criteria changed.

Version 1.0.1 matched all 37 supported findings and all four annotated incomplete outcomes. Precision, recall and ownership agreement were 100%. The run recorded zero healthy false alarms, credential canary leaks or inspected file modifications. The adversarial integration tests also covered malformed Compose input, diagnostic messages, run-local relationship records and private-key markers beyond the ordinary per-file limit.

Paired runs matched for all 16 variants, including both security annotation versions. All 14 historical variants retained their finding records. This preserved the 104 original, 11 source, six environment, 19 Docker artifact, 25 networking, 16 networking closure, 34 database, 16 database closure and 20 final database findings, plus both verified capability transitions.

## Real-workspace validation

| Workspace        | Effective Compose services | Recognized database services | Security findings | Supplemental bytes |
| ---------------- | -------------------------: | ---------------------------: | ----------------: | -----------------: |
| Deplix           |                          0 |                            0 |                 0 |          1,491,798 |
| ZipDrop          |                          3 |                            1 |                 0 |          2,097,081 |
| ZipDrop frontend |                          0 |                            0 |                 0 |          2,096,251 |
| ZipDrop backend  |                          0 |                            0 |                 0 |            887,484 |

ZipDrop root's two inspected Compose files contained three active service declarations. They showed zero privileged services, explicit user overrides, read-only root settings, supported added isolation-risk signals or explicit unrestricted host bindings. These zero counts describe the observed declarations. Ownership and severity fields were checked on the independently annotated fixtures. In the real scans there were no applicable findings to attribute.

SEC-002 was incomplete in Deplix because two files exceeded the diagnostic cap. In ZipDrop root it recorded 125 budget denials and three oversized files. In the frontend it recorded one budget denial and three oversized files. It evaluated the backend with neither kind of denial. Human and JSON findings agreed in all four scopes. Inspected file hashes, ZipDrop Git status and unrelated finding IDs were preserved, with zero inspected modifications reported.

## Performance

Five alternating fresh-process samples per build and workspace, in milliseconds.

| Workspace | Phase 4.3.5C.2               | Phase 4.3.5D                 | Median before / after | Median change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | ------------: |
| Deplix    | 2200, 2549, 2205, 1718, 1817 | 1871, 2335, 2519, 1809, 2147 | 2200 / 2147           |         −2.4% |
| ZipDrop   | 2817, 2758, 2844, 2352, 2754 | 2805, 2515, 2233, 2759, 2676 | 2758 / 2676           |         −3.0% |

Neither median exceeded the 15% investigation threshold. An earlier comparison during concurrent validation measured +0.6% on Deplix and +2.4% on ZipDrop, with one slow ZipDrop sample. The final-build comparison above did not reproduce that outlier. These timings measure full diagnostic processes.

## Packaged and Windows checks

The isolated package passed CLI version, SDK and strict NodeNext TypeScript consumer checks. The final tarball also passed CLI probes for isolation, execution, credentials, exposure and Nginx. All 39 Windows path and junction tests passed. The packaged interactive agent passed diagnosis, cached follow-ups, cancellation and recovery, workspace switching, resize and exit at 160×45 and 100×26.

## Engineering validation

Final-source coverage passed 1,744 tests across 62 files, with four skips. Global coverage reached 93.17% statements, 86.03% branches, 96.86% functions and 95.44% lines. This clears the configured 80% gates and the separate 85% global branch requirement.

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
