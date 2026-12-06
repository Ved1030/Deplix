# Phase 4.3.6.3A Python worker intelligence

**Accepted for bounded static Python worker intelligence.** The standalone backend scan establishes the requested interpreter and installation relationships. The root scan remains partial within its supplemental budget.

## Acceptance checklist

- [x] Correlate a supported Docker startup declaration and interpreter with a virtual-environment requirements installation.
- [x] Resolve supported imported constants and separately declared argument arrays.
- [x] Run the focused integration suite, including independent graph assertions.
- [x] Run the analyzer against the standalone ZipDrop backend and inspect the resulting endpoints.
- [x] Complete the engineering gates, paired historical benchmarks, performance measurements and package validation.

## Verified worker relationships

The backend graph probe found five invocations in server.js. The selected Docker stage starts npm, whose start script resolves to server.js. The interpreter selectors in all five calls resolved to /app/.venv/bin/python. The analyzer linked this interpreter to the virtual environment created by the logical RUN instruction starting at Dockerfile line 56, then to the requirements.txt copied into its working directory before installation.

| Invocation lines | Worker                       | Evidence                                                                                                                    |
| ---------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 2116 and 2160    | pdf_converter.py             | Both invocations select the PDF script constant. Its guarded pdf2docx import has an applicable distribution declaration.    |
| 2515 and 2680    | background_remover_worker.py | Both invocations select the background worker constant. Guarded rembg and PIL imports map to rembg and Pillow declarations. |
| 2823             | background_remover.py        | The first element of the separately declared argument array resolves to the fallback script.                                |

DEP-009 produced zero observations for this backend and retained a partial assessment for unsupported syntax. Its read ledger reported 37 inspected files, 96 requests, 94 cache hits and zero budget refusals. These are static configuration and reachability results. Runtime execution and package availability remain unknown.

## Regression evidence

The worker integration suite passed 91 tests covering the 52 frozen scenarios, seven Docker graph controls and 32 additional boundary cases. Positive cases checked connected endpoint identities for the caller, invocation, interpreter, virtual environment, installation command, requirements file and distribution, including a virtual environment copied from an earlier stage. Negative controls checked that different interpreters, a Compose override, a mount, external configuration and ambiguous PATH selection yield no distribution-to-installation claim.

## Static scope

Reachable JavaScript modules use the shared source resolver and AST cache. The constant resolver supports literal string exports, literal arrays, named re-exports and CommonJS object exports in bounded declaration modules. Docker analysis uses the scanner instruction parser with continued logical lines. It inspects selected stages, literal interpreter paths, inherited declarations, matching virtual-environment copies and supported Compose overrides. Unresolved runtime configuration and guarded Python imports can leave the rule partial.

## Benchmark and engineering results

All 25 normalized corpus pairs matched. Comparisons against the 23 historical variants preserved finding identities and all three verified capability transitions. The original worker corpus recovered 11 findings across 28 scenarios. The caller closure corpus recovered eight across 24 scenarios. Both scored 100% supported precision, recall and ownership agreement, with zero healthy false alarms. All 14 expected incomplete outcomes matched, the credential-canary checks passed and the benchmark recorded zero inspected writes. Both corpus checksums remain frozen.

The nine requested engineering commands passed. The final coverage run passed 2,033 tests across 63 files with four skips. Global coverage was 92.54% statements, 85.65% branches, 97.01% functions and 95.02% lines. The configured 80% gates and the 85% branch requirement passed. The 86.03% stretch target remains open. A separate native Windows run passed all 39 path and configuration tests, including the junction cases.

The packaged CLI and SDK passed isolated consumer checks, including strict NodeNext compilation. The packaged agent completed diagnosis, cached issues and explanations, cancellation and recovery, workspace switching and cache invalidation, resizing from 160 × 45 to 100 × 26, and exit. The Windows harness opened read/write console handles for the packaged process.

## Workspace and timing results

| Workspace        | Supplemental bytes | Worker chains | DEP-009 budget refusals |
| ---------------- | -----------------: | ------------: | ----------------------: |
| Deplix           |          1,616,636 |             0 |                       0 |
| ZipDrop root     |          2,097,080 |             0 |                       2 |
| ZipDrop frontend |          2,096,251 |             0 |                       0 |
| ZipDrop backend  |            889,464 |             5 |                       0 |

All four scans preserved unrelated finding IDs and reported zero inspected writes. Workspace hashes and ZipDrop Git status matched before and after the comparison. Image-only service declarations supply no local build provenance. The standalone backend graph describes its inspected Dockerfile.

Five alternating fresh-process pairs compared the phase 4.3.6.2 CLI with the current CLI. The Deplix median rose from 3,757 to 3,962 ms (+5.5%). The ZipDrop median fell from 4,510 to 3,741 ms (−17.1%). Neither workspace exceeded the 15% regression threshold.

[Machine-readable measurements, graph endpoints, individual samples and paired result hashes](../benchmarks/diagnostics/phase-4.3.6.3A-verification.json)
