# Phase 4.3.5B.1 networking intelligence closure

## Capability matrix

| Configuration                                    | Status                                                                                | Evidence and boundaries                                                                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordered Compose overlays                         | Implemented                                                                           | The SDK selects an ordered workspace-relative file list. Supported rules consume the same merged service map. Paths resolve relative to the first file.                                                        |
| Keyed ports, volumes, networks                   | Implemented                                                                           | Literal TCP/UDP mappings merge by binding, target, published port and protocol. Mounts merge by container destination. Network maps merge by membership and preserve aliases.                                  |
| Command, entrypoint, profiles and environment    | Implemented for literal deployment definitions                                        | Command and entrypoint sequences replace earlier values. Environment maps merge by variable name. Explicit profile activation and effective service ownership are shared.                                      |
| Working directories and Docker stage inheritance | Partial                                                                               | Supported local Docker stages and literal startup directories establish a local source association. Working directories outside the copied root, shell wrappers, and external image startup remain unresolved. |
| Nginx direct routing and named upstreams         | Implemented for literal static routes                                                 | PROXY-003 checks the selected listener port, explicit disjoint networks, unambiguous service aliases, and named loopback routes. PROXY-002 retains the existing published-port check.                          |
| Host versus container proxy                      | Implemented for explicit host networking and a literal named loopback route           | A single loopback-accessible host binding supports a host-port comparison. Host proxies running outside the declared project require additional evidence.                                                      |
| Node.js and Express                              | Implemented for the known application factory and literal startup subset              | Shared AST parsing follows recognizable HTTP/Express listener calls. Numeric environment overrides require deployment evidence.                                                                                |
| Next.js and Vite                                 | Implemented for literal startup scripts, flags and strict Vite listener configuration | Vite server and preview settings are evaluated separately. Dynamic config and plugin-controlled ports remain unsupported.                                                                                      |
| Flask and FastAPI/Uvicorn                        | Implemented for literal launch commands and a guarded local Python startup form       | The bounded token recognizer requires a known application instance and an unambiguous local call.                                                                                                              |
| Gunicorn                                         | Partial                                                                               | Literal bind arguments are supported. Arbitrary configuration modules, worker hooks and shell-computed bindings are deferred.                                                                                  |
| Unsupported or runtime-only configuration        | Deferred to Phase 7                                                                   | Custom merge directives, unresolved interpolation, external network identity, arbitrary scripts, multiple ambiguous listeners and image-only application internals do not establish runtime connectivity.      |

All new findings are potential static contradictions. Ambiguous aliases and upstream pools can produce an incomplete assessment and never a confirmed connection failure. The analysis runs locally, uses the existing scanner cache, relationship index, budgets and ownership, and does not execute source, Docker or network requests.

## Benchmarks

The initial closure corpus contains 30 independently annotated proxy cases. Version 1.0.1 preserves those annotations and adds eight independently frozen cases for entrypoint arguments, Compose overlays, Next.js scripts and Vite preview configuration. The final corpus matched all 16 expected findings with zero false positives, zero false negatives and 100% ownership agreement. All six annotated ambiguous outcomes remained incomplete, and healthy cases had zero findings and no incomplete assessments.

All nine corpus variants were run twice on the final implementation. Normalized outputs matched. The historical corrected corpus retained 104 findings, the source corpus 11, the environment corpus six, the artifact corpus 19 and the networking corpus 25. Historical finding records matched, with both transitions preserved. The initial historical 1.0.0 corpus retained its original annotation gap. [Closure benchmark results](../benchmarks/diagnostics/phase-4.3.5B.1-network.json)

## Workspace validation and performance

Human and JSON findings agreed across Deplix and ZipDrop root, frontend and backend. Existing unrelated finding IDs were preserved. File snapshots matched before and after diagnosis, and ZipDrop Git status stayed clean. ZipDrop root continues to publish image-only services. The local sources cannot establish which listeners run inside those images. The frontend and backend scan roots do not declare Compose projects. No runtime connection was attempted.

| Workspace | Baseline samples (ms)                 | Updated samples (ms)                  | Median change             |
| --------- | ------------------------------------- | ------------------------------------- | ------------------------- |
| Deplix    | 2,011 / 2,144 / 2,342 / 2,252 / 2,346 | 2,028 / 2,151 / 2,088 / 2,303 / 2,600 | 2,252 to 2,151 ms (-4.5%) |
| ZipDrop   | 3,277 / 3,059 / 3,286 / 3,167 / 3,515 | 3,199 / 3,358 / 3,332 / 2,875 / 2,995 | 3,277 to 3,199 ms (-2.4%) |

Five alternating fresh processes per build measured CLI startup, scanning, diagnosis and JSON output. Neither median crossed the 15% investigation threshold.

## Engineering checks

All nine requested npm commands passed. The suite reported 1,518 passing tests and four sandbox junction skips. The separate Windows boundary run passed all 39 tests. All four 80% coverage gates passed and global branch coverage was 85.31%. The isolated tarball passed a strict NodeNext TypeScript consumer, SDK listener and proxy smoke checks, and the Windows ConPTY interactive agent, including workspace switching, cached follow-ups, cancellation and recovery. The consumer used local copies of existing dependencies. Benchmark and smoke fixtures verified that synthetic environment values did not appear in diagnostic output.

## Acceptance

Phase 4.3.5B is closed for the practical static networking requirements. Core effective Compose selection, proxy routing, explicit network isolation and framework listener association are implemented and validated. Runtime-only limitations are listed in the capability matrix for Phase 7. Phase 4.3.5C is ready for separate authorization. Remote CI remains pending. Changes remain uncommitted and unpublished.
