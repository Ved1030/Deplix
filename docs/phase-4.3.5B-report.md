# Phase 4.3.5B Compose and application networking

## Resolution and diagnostics

NET-002 compares a Compose service's literal published TCP targets with a trusted local startup listener. It records resolved or contradictory listener relationships in the shared diagnostic graph. A single conflicting target, loopback-only binding, or port publishing combined with host networking can produce a potential finding. EXPOSE and package dependencies alone do not establish listeners. The rule keeps the existing ownership and evidence format, and the CLI UI is unchanged.

The Node analyzer uses the shared TypeScript syntax cache. It follows recognizable HTTP server factories and Express instances into simple top-level listener calls. It also recognizes literal runtime commands for Next.js, Vite with strict ports, Flask, Uvicorn and Gunicorn. The static model resolves a local Docker target, supported stage inheritance, working directory, exec command, and numeric ARG-to-ENV assignments. Observed inline numerical Compose environment values take precedence. Unresolved external values and env-file values retain uncertainty.

The SDK can explicitly select ordered Compose files and active profiles for NET-002 using `diagnose({ compose: { files, profiles } })`. It uses the first file's directory for relative paths. Supported scalar command changes and literal environment mapping overrides are merged. Untested keyed sequence merges, custom YAML merge tags, includes, inherited services and ambiguous implicit overlay choices retain uncertainty. The scanner no longer prints raw YAML excerpts in parser warnings.

PROXY-002 retains its existing unique shared-network alias resolution and DOCK-006 retains its artifact behavior. NET-002 provides static configuration evidence. It performs no network requests, runs no inspected code, and publishes no environment values. It uses the existing read limits, security reserve, redaction and cancellation infrastructure.

## Accuracy

The frozen networking corpus contains 40 cases and matched 25 true positives with zero false positives or misses. Precision and recall were both 100% on these cases. The Phase 4.3.5A baseline returned zero matches, zero false positives and 25 misses, with zero recall and undefined precision. Healthy false alarms remained zero. The original corrected corpus retained all 104 findings and 100% ownership agreement. Source retained 11 findings, environment retained six, Docker artifacts retained 19 and both capability transitions passed. All seven corpora matched across two normalized runs. [Networking benchmark results](../benchmarks/diagnostics/phase-4.3.5B-network.json)

## Real workspaces and performance

The run-local listener graph contained zero proven edges across the four requested workspaces. Deplix has no production Compose service with a locally provable published listener. ZipDrop frontend and backend are separate source scan roots without Compose documents. The root Compose files declare image-only backend services with host-loopback publications at ports 5000 and 5001, both targeting container port 5000. Staging declares a shared named network for backend and MongoDB. These documents supply neither a local build association nor a literal effective startup command. Therefore the backend Dockerfile and standalone source cannot establish which listener the selected image runs. No proxy relationship was inferred from this evidence.

Human and JSON findings agreed in all four workspaces. Repository snapshots matched before and after diagnosis, and ZipDrop Git status stayed clean. The 13 potential backend environment findings retained their IDs and certainty. Five alternating fresh processes per build included startup, scanner discovery, diagnosis and JSON rendering. Deplix moved from a 2,207 ms median to 2,133 ms (-3.4%). ZipDrop moved from 2,902 ms to 2,977 ms (+2.6%). Neither median crossed the 15% investigation threshold.

## Validation

All nine requested npm commands passed in the final sequence.

The suite reported 1,473 passing tests and four sandbox junction skips. The separate Windows boundary run passed 39 tests with no skips. All four 80% gates passed. Global coverage was 93.28% statements, 85.59% branches, 96.30% functions and 95.28% lines. The strict NodeNext TypeScript consumer verified the packaged SDK networking option and listener finding with local copies of the package dependencies. The isolated Windows ConPTY agent passed workspace switching, cached follow-ups, cancellation and recovery.

## Acceptance and readiness

The implemented networking subset has been validated locally. Full Phase 4.3.5B acceptance remains open for automatic source-side framework configuration and listener discovery outside the supported startup path, full Compose resource and overlay merge semantics, entrypoint overrides, and broader proxy routing and network-isolation diagnosis. The 40 frozen scenarios emphasize the NET-002 listener contract. Overlay, inheritance and framework tests currently run in the integration suite. Phase 4.3.5C remains pending. Remote CI remains pending.
