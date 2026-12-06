# Phase 4.3.4B advanced source and dependency intelligence

## Resolution

DEP-005 previously excluded every source file in a package when it found a framework or custom TypeScript resolution declaration. DEP-006 could verify explicit native ESM relative imports but could not follow local aliases or inspect workspace package entry maps. A declaration could therefore appear sufficient even when a local package's public export map blocked the actual import.

DEP-005 and DEP-006 now share a run-local source parser and resolver. They use the nearest inspected package manifest and the existing ownership, file inventory and project containment checks. The resolver distinguishes resolved, missing, ambiguous, unsupported and incomplete results. Unsupported imports carry forward an incomplete assessment alongside findings from supported imports in the same package. A declaration for an external package confirms the dependency relationship while installation and runtime behavior remain unverified.

- The TypeScript AST identifies imports, re-exports, literal dynamic imports and supported top-level CommonJS and TypeScript import-equals declarations. Type-only imports and known Node built-ins are excluded from missing-package findings. Computed imports preserve uncertainty. Conditional or locally shadowed `require` calls do not establish a dependency fault.
- Relative resolution accounts for native ESM, CommonJS and TypeScript or framework extension candidates. The resolver verifies in-workspace absence before reporting a local fault. Generated targets with insufficient evidence remain incomplete.
- TypeScript and Next.js path resolution supports literal `baseUrl`, exact and single-wildcard `paths`, and bounded local inheritance. React and Vite respect the same TypeScript mappings. Static Vite alias objects also support relative paths and a literal `fileURLToPath(new URL(..., import.meta.url))` form. Known Vite client and refresh specifiers are recognized. Dynamic framework config and plugin-provided imports can remain unsupported.
- Exact and wildcard package `exports` and `imports` inspect the selected local declaration. Supported conditions include `node`, `import`, `require` and `default`. Private or missing targets produce DEP-006 findings with the selecting manifest or configuration as evidence.
- DEP-004 reuses local path parsing for `file:`, `link:` and `portal:`. DEP-007 shares workspace membership and recognizes explicit workspace ranges, aliases and relative targets. It records contradictory version relationships and leaves duplicate package names ambiguous. Registry aliases, optional and peer declarations do not imply a missing installed package. A development-only dependency used by a literal native startup entry can produce a potential DEP-005 finding.

All diagnostic rule IDs remain stable. The SDK and JSON outcomes add optional `sourceResolution` counters. Source candidates, source inspections and exclusions are counted separately from resolved, missing, ambiguous, unsupported and incomplete import occurrences. Existing `reads` counts also include relevant supplemental configuration reads. No terminal renderer changed.

## Accuracy

Both historical corpus versions, their hashes and historical result files remain intact. The preserved 1.0.1 corpus spans 96 scenarios and 36 rules. The 33 new independently annotated cases were frozen before evaluation. They cover Node, TypeScript, Next.js, React, Vite and workspaces, including healthy, broken and ambiguous or unsupported cases.

| Corpus                   | Engine       | True positives | False positives | False negatives | Precision | Recall |     F1 |
| ------------------------ | ------------ | -------------: | --------------: | --------------: | --------: | -----: | -----: |
| Frozen 1.0.1 supported   | Phase 4.3.4A |            104 |               0 |               0 |      100% |   100% |   100% |
| Frozen 1.0.1 supported   | Phase 4.3.4B |            104 |               0 |               0 |      100% |   100% |   100% |
| Source 1.0.0             | Phase 4.3.4A |              5 |               0 |               6 |      100% | 45.45% | 62.50% |
| Source 1.0.0             | Phase 4.3.4B |             11 |               0 |               0 |      100% |   100% |   100% |
| Source transitions 1.0.0 | Phase 4.3.4B |              1 |               0 |               0 |      100% |   100% |   100% |

All 104 previously correct finding IDs were preserved. Application, service and combined ownership agreement remained 100% on the frozen supported corpus, with zero false alarms among 36 healthy cases. The new source corpus had 18 healthy, 11 broken and four ambiguous scenarios. Every ambiguity outcome matched its annotation and none yielded a finding. Normalized reruns matched for the frozen, expanded and transition runs after removing scenario timings.

Machine-readable results are available for the [frozen corpus](../benchmarks/diagnostics/phase-4.3.4B-frozen.json), [expanded source corpus](../benchmarks/diagnostics/phase-4.3.4B-expanded.json) and [capability transitions](../benchmarks/diagnostics/phase-4.3.4B-transitions.json).

Run the expanded and transition corpora with the installed benchmark runner.

```powershell
node node_modules/tsx/dist/cli.mjs benchmarks/diagnostics/run.ts --source-v1
node node_modules/tsx/dist/cli.mjs benchmarks/diagnostics/run.ts --source-transitions
```

The original corpus still classifies the package exports fixture as a historical gap. The separately versioned transition test describes the now-supported finding. It verifies DEP-006 at `packages/app/main.mjs`, owned by `packages-app`, with the package export map in evidence. It also verifies that the former React alias exclusion is now evaluated without a finding. The historical strict evaluator and its matching conditions are unchanged.

The fixture harness checked every path and file hash before and after diagnosis and checked serialized output for synthetic secret markers. The original Python startup-module gap remains outside this phase.

## DEP-005 in real workspaces

| Workspace        | Candidate files before / after | Inspected before / after | Excluded before / after | Resolved imports before / after | Unresolved imports before / after | Confirmed findings before / after |
| ---------------- | -----------------------------: | -----------------------: | ----------------------: | ------------------------------: | --------------------------------: | --------------------------------: |
| Deplix           |                      162 / 162 |                  91 / 91 |                 70 / 70 |                        55 / 267 |                           202 / 0 |                             0 / 0 |
| ZipDrop          |                      362 / 362 |                 62 / 226 |                 299 / 8 |                        14 / 835 |                             0 / 1 |                             0 / 0 |
| ZipDrop/frontend |                      295 / 295 |                  0 / 223 |                 295 / 4 |                         0 / 744 |                             0 / 0 |                             0 / 0 |
| ZipDrop/backend  |                        51 / 51 |                  48 / 48 |                   2 / 2 |                        14 / 228 |                             0 / 4 |                             0 / 0 |

A separately instrumented copy of the historical CLI counted the branches it actually took and reproduced the baseline read counts. Unresolved includes specifiers the engine did not resolve. The historical check skipped relative imports and other non-package specifiers in DEP-005 and omitted computed imports, so the phases classify different kinds of information. ZipDrop frontend's baseline examined zero source files. The updated frontend assessment remained partial because three files exceeded the per-file cap and 65 reads hit the supplemental budget. The root assessment had four oversized candidates and 124 budget denials. Each human-readable report agreed with JSON on the findings. There were zero DEP-005 findings, including potential findings, in the baseline and updated real workspace runs. Deplix retained its unrelated SEC-001 finding. All four assessments remained partial. ZipDrop Git status stayed clean and hashes of both repositories' tracked and nonignored files were unchanged.

## Performance and security

Five baseline and five updated fresh processes ran sequentially per workspace, alternating the builds. Node.js 22.17.1 on Windows measured process startup, discovery, diagnosis and JSON rendering together.

| Workspace | Baseline samples (ms)                 | Updated samples (ms)                  | Baseline / updated median (ms) | Change |
| --------- | ------------------------------------- | ------------------------------------- | ------------------------------ | -----: |
| Deplix    | 1,873 / 1,571 / 1,830 / 1,640 / 1,484 | 1,802 / 1,855 / 1,649 / 1,489 / 1,502 | 1,640 / 1,649                  |  +0.5% |
| ZipDrop   | 1,668 / 1,806 / 1,920 / 1,765 / 1,698 | 2,058 / 2,041 / 2,378 / 1,897 / 1,955 | 1,765 / 2,041                  | +15.6% |

Earlier ZipDrop median increases ranged from 9.5% to 16.3%. The final build measured +15.6%, just above the 15% investigation threshold. The final run used cached package configuration, avoided walking static-only syntax trees for dynamic imports, and reused budget denials until the reserved security budget could be used.

In five isolated ZipDrop runs per rule and build, DEP-005's median time after discovery was 643 ms before and 1163 ms after. The check's median inspected-file count rose from 62 to 304. DEP-006's corresponding times were 506 and 1141 ms. The two rules share reads in full diagnosis, so the isolated times should not be added. Expanded file coverage and resolution work explain the additional diagnosis cost. The full-process result also varies with startup and discovery. The performance increase is a measured tradeoff of broader inspection under the same read limits.

Inspection remains local and read-only. Aliases are read as syntax and data. Scanned configuration files, dependency scripts and source modules were never executed. The shared supplemental ceiling remains 2 MiB with a 512 KiB security reserve. The read cache preserves cancellation and retry eligibility when the reserve becomes available. No inspected workspace files changed.

## Validation

| Check                           | Result                                                                   |
| ------------------------------- | ------------------------------------------------------------------------ |
| `npm run typecheck`             | Passed                                                                   |
| `npm run lint`                  | Passed                                                                   |
| `npm run format:check`          | Passed                                                                   |
| `npm run test`                  | 1,325 passed and four sandbox junction skips                             |
| `npm run test:coverage`         | Passed all four 80% gates                                                |
| `npm run check`                 | Passed                                                                   |
| `npm run build`                 | Passed                                                                   |
| `npm pack --dry-run`            | Passed. Benchmark fixtures and reports were excluded.                    |
| `npm run benchmark:diagnostics` | 104 supported true positives and zero false positives or false negatives |

Global coverage was 93.17% statements, 84.46% branches, 96.26% functions and 95.06% lines. Branch coverage increased from 84.14% in Phase 4.3.4A. The diagnostic relationship index retained 100% branch coverage. The prior 85.71% relationship figure came from the separate scanner relationship traversal, which shares the filename. Its converging-edge regression test increased branch coverage to 91.42% with the graph implementation unchanged.

The separate Windows boundary and configuration run passed all 39 tests with zero skips. The local npm tarball was extracted into an isolated consumer and used local copies of the existing dependencies. A strict NodeNext TypeScript consumer compiled with exact optional properties and unchecked indexed access. Diagnosis, typed resolution counters, ownership filtering, abort and recovery all passed. The packaged agent passed Windows ConPTY diagnosis, cached follow-ups and explanations, workspace switching, cancellation, recovery, resize and exit.

## Remaining limitations and readiness

Static evidence cannot model arbitrary bundler plugins, computed imports, extended conditional export environments, generated modules absent from inventory, remote resolution or the installed contents of registry packages. Local TypeScript inheritance supports a bounded single-parent chain. Unsupported config shapes, duplicate workspace targets and missing evidence can keep the assessment partial. The packaged interface and dependencies remain compatible and the existing CI matrix is unchanged. Remote CI remains pending.

Phase 4.3.4B meets local acceptance based on preserved frozen accuracy, the expanded source corpus, the separately verified exports gap, and the quality gates. Phase 4.3.4C is ready for separate authorization. Changes remain uncommitted and unpublished.

## Acceptance closure

The original Phase 4.3.4B report used supported scenarios for its headline score and all scenarios for the rule, category, technology, split and kind breakdowns. This counted the `exports-gap` finding as surplus under DEP-006 and dependencies, even though the headline excluded historical gaps. Reporting version 2 uses one supported population for all five breakdowns. Each breakdown reconciles to the headline. The two historical capability gaps have their own accounting, and the exact frozen evaluation remains available for audit.

The same `exports-gap` observation passes the versioned transition against the identical fixture. It matches DEP-006 at `packages/app/main.mjs` with ownership `packages-app` and evidence from `packages/tool/package.json`. The gap summary records one verified transition, zero unexpected or missed transition findings, and zero unassessed findings. The Python startup-module gap remains open. The evaluator tests verify that findings with the wrong owner, duplicate or surplus findings and missed transition expectations remain visible.

The **143/144** frozen outcome count has one mismatch, `react-alias` under DEP-005. The frozen annotation expected `unavailable`, which Phase 4.3.4A returned with `unsupported-syntax` and a partial report. Phase 4.3.4B inspected both candidates, excluded zero, resolved the one mapped import to `src/button.tsx`, emitted zero findings and completed with DEP-005 evaluated. The separately versioned transition expects that evaluated outcome and passes. This is improved supported behavior and leaves the historical completeness expectation outdated. Frozen annotations, hashes, matching and existing reports remain intact.

The closure reruns preserve all 104 frozen supported findings and all 11 expanded source findings. The transition corpus retains one strict finding match and both expected outcomes. Each corpus was run twice and matched after removing scenario timings. [Frozen closure results](../benchmarks/diagnostics/phase-4.3.4B-closure-frozen.json) · [Expanded closure results](../benchmarks/diagnostics/phase-4.3.4B-closure-expanded.json) · [Transition closure results](../benchmarks/diagnostics/phase-4.3.4B-closure-transitions.json)

The **15.6% ZipDrop median increase** from 1,765 ms to 2,041 ms is accepted for Phase 4.3.4B. Phase 4.3.7 can profile which filesystem probes and resolver lookups dominate the extra time, then evaluate caching repeated path validation and consolidating the DEP-005 and DEP-006 source traversal. Those changes should preserve per-rule accounting, partial results, the shared read budget and its security reserve. The five-run ZipDrop root and frontend checks provide the comparison workloads.

`npm run check`, `npm run test:coverage`, `npm run build` and `npm run benchmark:diagnostics` passed in the closure run. The suite reported 1,328 passes and four sandbox junction skips. All four 80% coverage gates passed, with 84.46% global branch coverage. Phase 4.3.4B acceptance is closed. Phase 4.3.4C remains available for separate authorization. Remote CI remains pending.
