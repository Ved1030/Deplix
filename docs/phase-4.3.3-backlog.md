# Diagnostic benchmark backlog

Reproduce any row using the scenario command in the
[benchmark guide](diagnostic-benchmark.md). The baseline JSON includes
each surplus and missing observation, expected status, and evidence path.

| Priority          | Scenario and rules                       | Expected and actual evidence                                                                                                            | Impact and recommended phase                                                                                       |
| ----------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| P1                | workspace-upgrade · DEP-001, DEP-002     | Annotated root ownership for `package-lock.json` and `package.json`. Both findings were emitted with absent application identity        | Dependency findings can disappear under application filters. Investigate root coordinator ownership in 4.3.4       |
| P1                | workspace-upgrade · DOCK-004, PROXY-001  | Annotated root for `compose.yaml` service api and `nginx.conf`. Both locations and the service matched, but ownership was absent        | Infrastructure cannot be confidently assigned to a root owner. Clarify workspace-level boundaries in 4.3.5         |
| P1                | workspace-upgrade · BUILD-001            | Annotated root for `tsconfig.json`. The location matched and ownership was absent                                                       | Build guidance can be detached from the root workspace context. Investigate 4.3.6                                  |
| P1                | workspace-build · ENV-002, ENV-003       | Annotated root for `compose.yaml` service worker and `entry.mjs` service api. Locations and services matched, but ownership was absent  | Environment remediation may lack an application owner. Investigate manifest association in 4.3.4                   |
| P1                | workspace-build · NET-001, PROXY-001     | Annotated root for `compose.yaml` service api and `nginx.conf`. Ownership was absent                                                    | Network attribution is incomplete. Investigate 4.3.5                                                               |
| P1                | workspace-build · BUILD-002              | Annotated root for `package.json` and `tsconfig.json` evidence. Ownership was absent                                                    | Startup advice lacks the expected owning context. Investigate 4.3.6                                                |
| P2                | public-credential-name-healthy · DEP-005 | No credential finding was expected or emitted. The report was partial because Next.js import resolution excluded source candidates      | Healthy source remains incompletely assessed. Add framework-aware resolution in 4.3.4                              |
| P2                | exports-gap · unsupported                | A package subpath lies outside the declared exports map. No finding was emitted for `packages/app/main.mjs`                             | Startup can fail despite a declared workspace dependency. Add export-map resolution in 4.3.4                       |
| P2                | python-entry-gap · unsupported           | Gunicorn points to an absent local module in `Dockerfile`. No finding was emitted                                                       | Image startup may fail without an actionable finding. Add module resolution in 4.3.6                               |
| Corpus correction | migration-review · DOCK-004              | The initial annotation listed image-builder only. The builder service also selects the absent Dockerfile from the existing root context | Added the independently verified expectation in corpus 1.0.1. The original corpus and baseline remain reproducible |

The ownership discrepancy is observed. A likely cause is that root
coordinators and standalone applications use different discovery identities.
The next phase should determine whether the appropriate identity is a root
application or an explicit workspace owner before changing diagnostics.

## Unsupported and incomplete cases

| Scenario                         | Observed behavior                                                         | Follow-up                                                                     |
| -------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| external-secrets                 | ENV-001 unavailable. No local declaration was inspected                   | Model provenance and external provisioning in 4.3.4                           |
| vite-virtual-module, react-alias | DEP-005 unavailable. Custom resolution was excluded                       | Resolve supported aliases and framework virtual modules in 4.3.4              |
| conditional-ci                   | No runtime contradiction emitted                                          | Keep conditional execution uncertain. Expand supported CI evaluation in 4.3.6 |
| dynamic-stage                    | No stage contradiction emitted                                            | Track arguments and build-stage selection in 4.3.5                            |
| optional-env-file                | No missing-file finding for an optional or interpolated path              | Preserve that boundary. Resolve supported external mappings in 4.3.4          |
| network-isolation                | No container port mismatch emitted across unrelated networks              | Preserve isolation when expanding topology in 4.3.5                           |
| oversize-source                  | SEC-002 unavailable within the file-size limit                            | Improve bounded coverage in 4.3.7                                             |
| workspace-ambiguity              | No missing-package finding where duplicate names made ownership ambiguous | Preserve ambiguity and expose duplicate-name evidence in 4.3.4                |
| example-boundary                 | No finding for an excluded sample manifest                                | Retain production scope separation in 4.3.7                                   |
