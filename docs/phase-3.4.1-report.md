# Phase 3.4.1 Terminal Experience Refinement

## Design and implementation

The Phase 3.4 interface placed a compact title and selection lists at the top left and used a plain prompt. This workspace already contained an uncommitted Phase 3.4.1 redesign. The refinement preserved that work and addressed concrete gaps in editable cursor placement, constrained layouts, redraws and Git footer metadata.

The native TypeScript renderer remains the right fit for this phase. It already controls terminal cells, SGR styling, bracketed paste, the alternate screen and a coalesced redraw. The redesign uses a custom five-row DEPLIX.AI block wordmark, constrained centered surfaces, a teal accent for local mode and purple for Advanced AI. It adapts to reported light and dark backgrounds and offers true-color, 256-color, basic-color, NO_COLOR and ASCII rendering. Basic-color terminals retain the native background.

Startup centers the wordmark and workspace or mode selector. Before the first request, a centered composer shows an example request, real mode status and contextual shortcuts. In conversation, the composer moves to the bottom and the wordmark gives that space to scrollable messages. Clearing conversation history keeps the established session layout. The palette and workspace picker share the same styled surfaces. User requests have a filled accent stripe, and tool progress, warnings and reports have separate visual treatments.

The composer now uses the same grapheme and cell calculation for rendered text and its caret. Long workspace paths scroll with the caret, short terminals prioritize the composer, and narrower shortcuts use whole labels. Frame writes skip unchanged output. The Git footer reads only a bounded regular HEAD file within the workspace and ignores stale asynchronous results. Partial scans have their own outcome label. The project view aggregates framework names across nested applications without changing scanner detection.

## Visual review

The attachment folder contained the written brief only. There were no screenshot files to inspect. The comparison therefore uses the described qualities of the OpenCode reference and the recorded Phase 3.4 interface. The implementation adopts a centered visual hierarchy, a filled composer, contextual hints, and a split footer using Deplix's own mark and palette.

- `.visual-review/phase-3-4-1/windows-pty-frames.html` replays color and cursor updates from the production CLI in Windows PowerShell ConPTY.
- `.visual-review/phase-3-4-1/windows-pty-frames.txt` provides the same reconstructed frames as plain text.
- `.visual-review/phase-3-4-1/renderer-frames.txt` contains controlled renderer frames, including the narrow and ASCII fallbacks. Its fixture content is separate from the live PTY evidence.
- `.visual-review/phase-3-4-1/live-data-responsive-frames.txt` shows the actual renderer at 60, 80, 100, 120 and 160 columns, plus a 60-column conversation with real scanner output.

The live capture covers startup, workspace selection, mode selection, both empty modes, typing, active conversation, the Deplix and ZipDrop scans, report scrolling, cached dependency output, palette search, workspace switching, multiline paste, cancellation, recovery, and exit code 0. ZipDrop identified three applications and 77 dependencies, with Next.js, React and Express shown in the combined framework line. The literal PTY stream can place two update strings adjacent to one another when cursor positioning is stripped. The replay applies those coordinates and shows separate rows.

GUI screenshots, physical terminal resize, Windows Terminal and VS Code host applications, Linux and macOS PTYs, and Node.js 24 were not independently exercised here. Responsive sizing was checked through rendered frames and controlled terminal resize events. The six-environment CI matrix is unchanged. Remote CI has not run for these uncommitted changes.

## Validation and scope

The intake suite ran 58 files with 1,190 passing tests and four sandbox-dependent junction skips. The prior Phase 3.4 report had 1,152 tests. Each intake validation command returned 0. The first coverage measurement was 92.93% statements, 81.84% branches, 95.49% functions and 93.98% lines. New regression assertions cover wide grapheme caret placement, long workspace paths, short terminals, clearing the active view and rejecting oversized or non-file Git metadata.

The refinement modifies `src/cli/tui/app.ts`, `cells.ts`, `git.ts` and `view.ts`, along with renderer and Git tests. The intake worktree already included uncommitted agent, theme, logo, terminal, test and documentation changes. No new runtime dependencies, scanner changes, configuration permission changes, Phase 4 work, or package publication were introduced in this refinement.

The locally generated tarball installed 46 packages in a fresh temporary project outside the repository. Help, version, redirected help fallback, invalid-workspace exit code, Deplix and ZipDrop human and JSON scans, SDK import, and TypeScript consumer declarations passed. The installed executable displayed the welcome screen and exited with code 0 in ConPTY. No unrelated public package was installed.

### Final quality gates

| Command                 | Exit code | Result                                                                      |
| ----------------------- | --------: | --------------------------------------------------------------------------- |
| `npm run typecheck`     |         0 | Strict compilation includes 70 source files and all 58 test implementations |
| `npm run lint`          |         0 | Passed                                                                      |
| `npm run format:check`  |         0 | Passed                                                                      |
| `npm run test` (twice)  |      0, 0 | 1,199 passing tests in 58 files each, zero skips                            |
| `npm run test:coverage` |         0 | All four 80% thresholds passed                                              |
| `npm run check`         |         0 | Passed                                                                      |
| `npm run build`         |         0 | CLI, SDK and declarations built                                             |
| `npm pack --dry-run`    |         0 | 25 package entries, 317.6 kB compressed                                     |

Coverage was **93.09% statements**, **82.01% branches**, **95.48% functions** and **94.16% lines**. The full runs exercised all four Windows junction tests. Two intermediate assertions failed because they expected the old partial-scan label or omitted the input history used by the empty-state check. They were corrected and the full commands were rerun.

The worktree remains on `main` with the pre-existing uncommitted changes and this refinement. Package metadata, the lockfile and the CI workflow were preserved. Local Phase 4 readiness is **YES**. The additional host checks and comparison against the missing reference images remain unverified. No commit or push was performed.
