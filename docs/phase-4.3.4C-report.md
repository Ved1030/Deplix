# Phase 4.3.4C environment intelligence

ENV-001 previously associated scanner regex matches with sets of declaration names. It could count a template as a runtime source and had limited evidence for applications with no local declarations. ENV-003 previously recognized a single textual guard. The shared replacement uses the existing diagnostic ownership, file inventory, parser and relationship caches.

JavaScript and TypeScript environment references use the TypeScript syntax tree shared with import diagnostics. Supported forms include literal property and bracket access, destructuring, defaults, startup guards and literal Zod or Joi schemas applied to the environment. Python support recognizes literal environment access using bounded token analysis. Computed keys retain uncertainty.

Environment provisioning is tracked independently from whether the source marks a reference required, optional or defaulted. Example files document a contract. Generic Node and Python dotenv files do not establish runtime loading. Next.js and Vite use supported production-mode precedence. GitHub Actions and Vercel declarations can establish an external source with deployment context still unresolved. Docker build arguments and Compose interpolation inputs are distinct from service runtime variables. For supported Compose startup commands, inline mappings override later-to-earlier env files and local image ENV defaults. Sibling services remain isolated. An explicit empty override against a supported nonempty startup guard is reportable with static evidence.

SEC-001 keeps the existing rule ID and potential certainty. It covers sensitive-looking public names and static Next.js client-build environment mappings. Reports contain counts and evidence locations, with no environment values. The code does not load values into the process environment, execute inspected files, or contact deployment providers. The 2 MiB supplemental cap and 512 KiB security reserve remain in force.

## Accuracy and determinism

The separately frozen 33-case environment corpus covers application isolation, example declarations, defaults, external provisioning, Python, Next.js, Vite, Compose and CI. The [machine-readable environment results](../benchmarks/diagnostics/phase-4.3.4C-environment.json) use the same strict evaluator as the prior corpora. Historical annotations and results remain unchanged. All five corpora matched across two normalized runs. The initial 1.0.0 corpus retained its historical annotation gap with 103 matches and one surplus builder finding. The 1.0.1 completeness score remains 143/144 because the separately verified React alias transition now evaluates successfully.

On the environment corpus, the accepted baseline had 2 true positives, 4 false positives and 4 false negatives. The updated engine had 6 true positives and no false positives or false negatives, for 100% precision and recall on these fixtures. The frozen 1.0.1 corpus preserved all 104 finding IDs and 100% ownership agreement, with zero healthy false alarms. The expanded source corpus retained 11 matches and the separate transition corpus retained the exports finding and both expected outcomes.

## Real-workspace validation

| Workspace        | References | Required | Declarations | Relationships | Statically supplied | Unresolved references | Confirmed findings |
| ---------------- | ---------: | -------: | -----------: | ------------: | ------------------: | --------------------: | -----------------: |
| Deplix           |     11 / 0 |    — / 0 |        0 / 0 |        11 / 0 |               — / 0 |                11 / 0 |              0 / 0 |
| ZipDrop          |   59 / 104 |    — / 0 |        0 / 2 |       59 / 39 |               — / 0 |               59 / 39 |              0 / 0 |
| ZipDrop frontend |    19 / 47 |    — / 0 |        0 / 0 |        19 / 4 |               — / 0 |                19 / 4 |              0 / 0 |
| ZipDrop backend  |    37 / 66 |    — / 0 |       0 / 18 |       37 / 36 |               — / 0 |               37 / 22 |              0 / 0 |

Counts are baseline / updated. A separately instrumented baseline counted name-and-owner reference groups and unique owned declarations. Current counters measure reference occurrences and declaration records, so the columns compare the engine's observed scope and use different counting units. The baseline did not classify requirements or statically supplied values. An unresolved reference here is external, ambiguous or unsupported. Incomplete file reads are tracked separately.

ENV-001 remains partial in Deplix because one source exceeded the file-size cap. The syntax-aware pass found no environment references in readable sources. ZipDrop root had four oversized and 159 budget-rejected files, plus 36 external and three unsupported references. The frontend had three oversized and 65 budget-rejected files, plus four external references. The backend had one oversized file, 19 external and three unsupported references. It emitted 13 potential declaration coverage findings and zero confirmed failures. All four human reports agreed with JSON. Both repository file snapshots matched, and ZipDrop Git status remained clean.

## Performance

Five alternating fresh processes per build measured startup, discovery, diagnosis and JSON rendering. The accepted Phase 4.3.4B build was the baseline.

| Workspace | Before (ms)                           | After (ms)                            | Median change              |
| --------- | ------------------------------------- | ------------------------------------- | -------------------------- |
| Deplix    | 1,969 / 1,645 / 1,595 / 1,780 / 1,725 | 1,998 / 1,863 / 1,932 / 2,030 / 1,713 | 1,725 to 1,932 ms (+12.0%) |
| ZipDrop   | 2,119 / 1,944 / 1,939 / 1,984 / 2,106 | 2,257 / 2,360 / 1,972 / 2,091 / 2,129 | 1,984 to 2,129 ms (+7.3%)  |

## Validation and readiness

The strict NodeNext TypeScript consumer used the isolated tarball with local copies of its existing dependencies. It verified typed counters, application ownership, redaction, cancellation and recovery. The Windows ConPTY agent verified diagnosis, cached explanations, workspace switching, cancellation, recovery and resize. The separate filesystem and configuration run passed all 39 tests, including Windows junctions.

The Windows suite recorded 1,365 passes and four sandbox junction skips. The coverage run passed all four 80% gates. Global coverage was 93.16% statements, 84.68% branches, 96.09% functions and 95.16% lines. Branch coverage improved from 84.46% and finished 0.32 percentage points below the 85% target.

Remaining scope limits include computed names and schema shapes, arbitrary framework configuration, dynamic Compose deployment overlays and multi-stage image provenance. External runtime values cannot be verified through local static inspection. Remote CI remains pending.

Phase 4.3.4C meets local acceptance on the supported environment corpus and the historical regression suites. Phase 4.3.5 is ready for separate authorization. Changes remain uncommitted and unpublished.
`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run test`, `npm run test:coverage`, `npm run check`, `npm run build`, `npm pack --dry-run` and `npm run benchmark:diagnostics` all passed on the final rerun.
