# Phase 4.3.3 independent diagnostic benchmark

## Starting point and method

The worktree started clean at `d1cbb3a`. The baseline aggregate check passed
with 1,268 tests and four Windows junction skips in this sandbox. The user
reported 1,272 passing tests outside the sandbox and six passing CI jobs for
that checkpoint. CI for the benchmark changes remains pending.

The benchmark calls the public SDK with production scope in a temporary
workspace for each scenario. It records fixture content hashes, compares
them before and after diagnosis, and checks the full result for the
synthetic key canary before writing projected evidence. The manifest
hash was frozen before the first run. Results are matched one-to-one
by rule, primary location, ownership, supporting evidence, and grouping.
Severity and certainty agreement are measured separately.

Corpus 1.0.0 is preserved with its original hash and results. Version
1.0.1 adds an omitted annotation for a second failing Dockerfile reference
in `migration-review`. The Compose fixture independently establishes that
both services select the absent file. Fixture bytes and other expectations
are identical between versions. No diagnostic engine code was changed.

## Corpus and results

The corpus has **96 scenarios** across 61 development and 35 reserved
cases. It includes 48 broken, 36 healthy, 10 ambiguity, and two
capability-gap scenarios. The corrected version declares **104 supported
findings**. Each of the **36 rules** has a positive scenario and a healthy
negative contract. Mixed scenarios cover multiple independent faults in
one deployment, separate application identities, and shared root causes.

| Measurement                     | Initial 1.0.0 | Corrected 1.0.1 | Target |
| ------------------------------- | ------------: | --------------: | -----: |
| True positives                  |            93 |              94 |        |
| False positives                 |            11 |              10 |        |
| False negatives                 |            10 |              10 |        |
| Precision                       |        89.42% |          90.38% |    95% |
| Recall                          |        90.29% |          90.38% |    90% |
| F1                              |        89.86% |          90.38% |    92% |
| Healthy false-alarm rate        |          0/36 |            0/36 |    ≤5% |
| Exact scenario pass rate        |         92/96 |           93/96 |        |
| Application ownership agreement |        90.29% |          90.38% |   100% |

The ten strict false positives and ten false negatives are paired ownership
mismatches. Their rule, source location, and applicable service matched the
expectations. The engine omitted the annotated root application in two
mixed workspace scenarios. Resolving whether these findings should carry a
root application or an explicit workspace owner is a future requirement.
All aligned observations matched the required evidence, grouping, service,
severity, and certainty. Agreement is measured on the aligned observations,
including service absence where expected.

| Category      |  TP |  FP |  FN |
| ------------- | --: | --: | --: |
| Build         |   3 |   2 |   2 |
| CI/CD         |   5 |   0 |   0 |
| Configuration |   3 |   0 |   0 |
| Database      |   7 |   0 |   0 |
| Dependencies  |  16 |   2 |   2 |
| Deployment    |   7 |   0 |   0 |
| Docker        |  15 |   1 |   1 |
| Environment   |   6 |   2 |   2 |
| Network       |   3 |   1 |   1 |
| Proxy         |   7 |   2 |   2 |
| Runtime       |  12 |   0 |   0 |
| Security      |  10 |   0 |   0 |

The machine-readable baseline contains per-rule, per-category, per-technology,
and per-split results. Reserved cases had 34 matched faults and no surplus
or missed findings. Development cases had 60 matched faults with ten surplus
and ten missed findings. Those sets have different case mixes.

All 144 explicitly annotated rule outcomes agreed. Seven reports were
partial, including one healthy scenario affected by unsupported Next.js
import resolution. Five of the ten ambiguity cases were partial, and none
of the ten produced findings. Neither of the two broader deployment gaps
was detected. This gap result is separate from supported-capability recall.
Across those two unsupported problems and the 104 supported faults, the
strict match count was 94 of 106. This measures coverage of this corpus.

## Reproduction and security

The corrected full corpus was run twice and its normalized diagnostic
results matched. Normalization removes timing only. Every scenario
preserved fixture paths and file bytes and reported zero modifications.
No synthetic key marker or body appeared in the checked SDK output.
The benchmark starts no services and executes no fixture code. It does
not need dependency installation inside any fixture.

On Windows with Node.js 22.17.1, summed SDK diagnosis time was 3,352 ms
across the corrected baseline. The scenario median was 21 ms and the range
was 9–823 ms. These timings exclude materializing and hashing fixture files.

## Validation

The unit suite passed with 1,278 tests across 61 files, including ten
evaluator cases. Four Windows junction tests skipped in the sandbox.
The separate path and configuration run outside the sandbox passed all
39 tests with zero skips.

| Global coverage | Statements | Branches | Functions |  Lines |
| --------------- | ---------: | -------: | --------: | -----: |
| This run        |     93.26% |   84.06% |    96.16% | 95.04% |

All four mandatory 80% thresholds passed. Benchmark code is exercised
by evaluator tests and end-to-end reproducibility runs. Production
coverage retains its existing source scope.

| Command                         | Exit code |
| ------------------------------- | --------: |
| `npm run typecheck`             |         0 |
| `npm run lint`                  |         0 |
| `npm run format:check`          |         0 |
| `npm run test`                  |         0 |
| `npm run test:coverage`         |         0 |
| `npm run check`                 |         0 |
| `npm run build`                 |         0 |
| `npm pack --dry-run`            |         0 |
| `npm run benchmark:diagnostics` |         0 |

The package dry run excluded both fixture and baseline directories. The
built CLI reported version 0.1.0 and 36 rules. The SDK exercised the same
existing production engine throughout the benchmark. No CLI renderer,
diagnostic rule, relationship resolver, or CI workflow changed.

## Acceptance

Phase 4.3.3 acceptance is complete. The benchmark establishes an independently annotated and reproducible
baseline for the documented supported cases. The precision, F1, and
application ownership engineering targets remain open. The benchmark
is ready to guide Phase 4.3.4, which has not started. It does not establish
general accuracy beyond these fixtures. Fixture variety, independent
assessment of the root attribution policy, and additional unsupported
deployment cases remain future corpus work.
Changes remain uncommitted.

The [benchmark guide](diagnostic-benchmark.md) documents commands and scoring.
The [prioritized backlog](phase-4.3.3-backlog.md) records every observed
discrepancy and uncovered capability.
