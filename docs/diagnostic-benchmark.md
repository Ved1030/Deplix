# Diagnostic accuracy benchmark

The corpus is defined in `benchmarks/diagnostics/corpus.ts`. Each scenario
materializes its project files under a fresh temporary workspace. The runner
passes only that directory to the public Deplix SDK. Annotations, the
evaluator, and reports stay outside inspected workspaces. The benchmark
does not run fixture code, dependency installation, or deployment commands.

Run the suite and inspect its concise summary.

```powershell
npm run benchmark:diagnostics
```

Use the installed local tsx entry directly for options. This avoids Windows
shell differences in forwarding npm arguments.

```powershell
node node_modules/tsx/dist/cli.mjs benchmarks/diagnostics/run.ts --output result.json
node node_modules/tsx/dist/cli.mjs benchmarks/diagnostics/run.ts --scenario workspace-upgrade --json
node node_modules/tsx/dist/cli.mjs benchmarks/diagnostics/run.ts --normalized
```

Report output uses exclusive creation. Choose a new filename for each run.
Compare parsed JSON with `durationMs` removed to reproduce the baseline.
The baseline records the engine's Git commit, Node version, scope,
corpus version and hash, per-scenario timing, and fixture content hashes.
The package allowlist excludes the benchmark corpus and machine report.

## Ground truth and scoring

The canonical hash covers the JSON serialization of all scenarios,
annotations, and fixture bytes. The runner checks it against
`ground-truth.sha256` before diagnosis. This hash was frozen before the
first execution. A future change to an annotation requires a version change,
a justification from the underlying project semantics, and preservation
of the previous baseline.

Version 1.0.1 corrects one omitted annotation in `migration-review`.
Inspection of the rendered Compose fixture confirms that both the builder
and image-builder services select the absent `Dockerfile.api` from the
existing root context. The initial fixture bytes and all other annotations
stay the same. The 1.0.0 lock and baseline remain available. Add `--initial`
to reproduce that version.

Supported cases include annotated positive and healthy negative examples
for every rule and mixed release configurations. Ten ambiguity cases
exercise dynamic, isolated, excluded, oversized, or externally supplied
evidence. Two capability gaps track real failures outside the currently
supported catalog. Reserved cases are designated before the run and are
kept separate in the report. Since the corpus is public, reserved means
held out of tuning, rather than hidden from developers.

An expected fault matches by rule, primary file, required supporting
locations, application, service, and the set of grouped source rules.
Maximum one-to-one matching preserves independently specified fault
identities and counts surplus observations as false positives. An ownership
or evidence mismatch counts once as a missed expectation and once as a
surplus observation. Severity and certainty agreement are measured separately
and affect exact scenario passes. A secondary pairing by rule plus primary
file or ownership measures agreement on observations with a plausible
counterpart. It includes the denominator in the report.

Supported recall includes missed faults when a check was unavailable.
Healthy incomplete results are counted separately and fail exact scenario
evaluation. Ambiguous and gap cases are reported separately and do not
earn credit for fault detection through abstention. Precision, recall,
and F1 are JSON `null` when their respective denominators are zero.
The known capability gaps are a separate denominator for future follow-up.

The files and their SHA-256 hashes are checked before and after diagnosis.
Reports project findings and evidence locations without raw evidence
content. The runner checks the full SDK report for the fixture's synthetic
key marker and body before projecting and serializing it.
