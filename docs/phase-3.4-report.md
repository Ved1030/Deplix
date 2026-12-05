# Phase 3.4 Interactive Agent TUI

## Summary

Deplix opens a terminal workspace picker, working-mode selector, and persistent conversational workspace on supported terminals. The existing scanner is the first tool. It runs only on request, emits actual progress, and supplies cached data for follow-up commands. Commander still handles direct commands. The public SDK entry point is unchanged.

## Baseline

The initial worktree was clean on `main` at `6d794ea`, tracking `origin/main`. Before the new modules entered the suite, Windows Node.js 22.17.1 ran 50 files with 1,116 passing tests and four environment-dependent junction skips. Coverage passed with 93.20% statements, 83.58% branches, 95.36% functions and 93.85% lines. Typecheck, lint, format check, tests, coverage, build and package dry run returned 0. The combined check overlapped the first implementation edit and returned 1 on that file's formatting, so it was not a clean baseline measurement. Phase 3.3.1 previously verified the four junction cases with junction creation available.

## Technology and architecture

The implementation uses Node.js terminal streams with a TypeScript renderer. React and Ink were considered for their component and flex layout model. The native prototype verified a fixed composer, viewport updates, real input, and ANSI cleanup in Windows ConPTY. It keeps the terminal adapter in control of bracketed paste, raw mode, and redraws with no new runtime dependencies. An Ink build and a cross-platform framework comparison were not run.

- `src/agent/commands.ts` owns the registry, aliases, usage, capability phases, deterministic intent parsing and palette search.
- `src/agent/session.ts` owns conversation and input history, the selected mode, operation identifiers, progress and cancellation, and the last compatible scan. It dispatches real scanner actions and validated workspace changes independently of terminal rendering.
- `src/agent/intelligence.ts` converts scanner data to bounded structured views and strips terminal controls and recognized credentials from displayed text.
- `src/cli/tui/input.ts`, `view.ts` and `app.ts` handle grapheme editing, bracketed paste, responsive frames, keyboard navigation, and terminal lifecycle.
- `src/cli/index.ts` selects the TUI only for supported interactive launches. `src/scanner/orchestrator.ts` exposes immutable scanner defaults for the configuration view. The scanner pipeline, dependencies, strict compiler options, test coverage scope and SDK exports are unchanged.

The visual system uses cyan for local mode and purple for Advanced AI, with green completion and labeled warning/error states. Layout uses the available terminal size and the terminal's background. A plain-text fallback replaces decorative Unicode and respects `NO_COLOR`.

## Session behavior

The initial workspace is the working directory unless a project option is supplied. The workspace picker supports reuse, explicit directory entry, cancellation and exit. Directory changes reuse CLI validation and configuration initialization. They invalidate cached intelligence and mark the transition in history.

The composer supports cursor and line navigation, Unicode graphemes, a 16,384-character draft, bracketed multiline paste and 40 recalled commands. Conversation history holds up to 100 messages. Reports limit rows and per-row text, and the viewport can browse earlier messages while new output arrives. The palette matches command names, descriptions and aliases. Exact command names take precedence over description matches. Future commands appear with their planned phase and cannot execute.

The scanner reports real progress and records the operation's workspace and cancellation token. A new request cannot launch a second concurrent operation. A cancelled or failed refresh leaves the previous scan available with its timestamp. Follow-up reports identify the previous scan and ask for a scan when the workspace has no cache. `/config validate` reloads and validates the current workspace configuration and invalidates the cache. `/clear` clears the conversation view while retaining the scanner cache.

See the [README](../README.md#interactive-mode) for the command list, example phrases and keys. Future diagnostics, repairs, verification, rollback and AI provider execution remain deferred. Advanced AI mode exposes the same local tools and shows its planned provider status. No model credentials, remote service calls, project code execution, telemetry or project writes were introduced.

## Security and lifecycle

The UI renders allowlisted scanner fields and environment names, preserves existing scanner secrets protections, and omits raw configuration and container environment values. It filters terminal sequences, controls and directional overrides. The existing recognizer redacts common credential patterns, and the session masks PEM private keys and does not replay unsupported input. Drafts and session history are in memory only.

The TUI uses raw input, bracketed paste and an alternate screen only for compatible TTYs outside CI. Shutdown cancels active scans, removes listeners and timers, and restores bracketed paste, raw input and cursor state. A Windows PTY probe returned successfully from the session with raw mode off, but ConPTY retained the console read. The Windows executable now exits after the terminal restoration write completes. A subsequent production PTY run and the installed executable both exited with code 0. Live resize is exercised using controlled terminal streams. Direct fallback and JSON output remain available with redirected streams.

## Verification

Controlled tests exercise command parsing, disabled commands, mode changes, workspace validation and invalidation, real scanner progress, cached replies, cancellation, TUI keyboard behavior, lifecycle, secret handling and the rendered viewport at 60, 80, 100, 120 and 160 columns. The old zero-argument test that only checked the Commander name now checks the CI fallback and absence of TUI control sequences. Existing legacy menu unit tests still cover the retained prompt helpers.

The prototype Windows PowerShell PTY opened the welcome screen, accepted ZipDrop via the workspace picker, selected Detection & Basic Fix, and ran the scanner. The root result contained three applications and 77 dependencies. A backend follow-up showed actual owned dependency versions from that cache. The session also rendered configuration, switched to Advanced AI, accepted a multiline paste, cancelled a running scan and processed another prompt.

Visual artifacts are local and ignored by Git.

- `.visual-review/phase-3-4/windows-pty.txt` contains text extracted from actual Windows PTY redraws.
- `.visual-review/phase-3-4/responsive-frames.txt` contains actual renderer output at five terminal sizes using a scanner fixture. These are controlled frames, not PTY screenshots.
- `.visual-review/phase-3-4/installed-pty.txt` captures the installed executable, a multiline 3,200-character draft with Unicode, and clean exit. The paste remained a draft.

In the captured Windows sessions a Deplix scan took 1,710 ms and a ZipDrop root scan took 1,260 ms according to the scanner. The compiled CLI grew from 232.18 KB to 273.60 KB. The SDK bundle remained 27.56 KB. The package dry-run tarball grew from 252.5 KB to 287.1 KB. The package manifest and lockfile have no dependency changes.

### Final quality gates

| Command                   | Exit code | Result                                                                                                            |
| ------------------------- | --------: | ----------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`       |         0 | Strict validation includes all 66 source files and 52 test implementations, confirmed with `tsc --listFilesOnly`. |
| `npm run lint`            |         0 | Passed                                                                                                            |
| `npm run format:check`    |         0 | Passed                                                                                                            |
| `npm run test` (two runs) |      0, 0 | 1,152 tests in 52 files each, zero skips                                                                          |
| `npm run test:coverage`   |         0 | All four 80% gates passed, zero skips                                                                             |
| `npm run check`           |         0 | Typecheck, lint, format and all tests                                                                             |
| `npm run build`           |         0 | CLI, SDK and declarations                                                                                         |
| `npm pack --dry-run`      |         0 | 24 package files                                                                                                  |

Final coverage was **92.50% statements**, **81.90% branches**, **93.97% functions**, and **93.55% lines**. The agent modules had 92.01% statement coverage and 79.27% branch coverage. The TUI modules had 87.13% statement coverage and 74.06% branch coverage. The final runs included all four Windows junction tests, with no worker crashes, OOM failures, unhandled errors, or signal-listener warnings.

### Isolated package

The final tarball installed with 46 packages into a fresh temporary project outside the source tree. The installed CLI passed help, version, redirected and non-interactive fallback, standalone scan and JSON checks. ZipDrop reported 77 root, 56 frontend and 19 backend dependencies. Invalid workspace handling returned 1. The SDK imported without launching the CLI, and a strict TypeScript consumer resolved the declarations from the installed package. The installed TUI opened and exited with code 0 in Windows ConPTY.

### Remote and cross-platform verification

Remote workflow results were not accessible through the GitHub Actions page or API in this environment. The six existing Ubuntu, Windows and macOS jobs on Node.js 22 and 24 remain configured. Windows Terminal and VS Code terminal host applications, Linux and macOS interactive sessions, and Node.js 24 were not independently exercised here.

## Git status and readiness

The work remains uncommitted on `main`. The closure changes add the agent and TUI files and two integration suites, adjust the CLI entry point and scanner-default export, replace the old menu launch assertion, and update documentation and artifact ignores. No commit, push, publication or Phase 4 work was performed. Local Phase 4 readiness is **YES**. Remote CI and the additional terminal hosts remain unverified.
