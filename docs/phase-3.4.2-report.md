# Phase 3.4.2 Final Terminal UI Polish

## Final scrolling and terminal identity follow-up

The existing renderer already used an alternate screen, absolute cursor addressing and row erases. The app-side gaps were missing mouse reporting, implicit autowrap, and an unrestricted path from SDK debug logging to the terminal during interactive workspace changes. The actual VS Code tab continued to show `node` after the title change. VS Code can label tabs by the foreground executable, independently of the title requested by the application. [VS Code terminal appearance](https://code.visualstudio.com/docs/terminal/appearance#_tab-text)

- `src/cli/tui/app.ts` enables SGR mouse reporting, disables autowrap while the TUI owns the alternate screen, bounds writes to the live terminal dimensions and reserves its last column. Mouse wheel and PgUp/PgDn only change the conversation offset. Resize redraws the current viewport. Exit resets mouse reporting, wrap, cursor, bracketed paste and the alternate screen without erasing shell history.
- `src/cli/tui/input.ts` decodes wheel-up and wheel-down reports, including split reads. Other mouse reports are consumed without entering the composer.
- `src/logging/index.ts` scopes default terminal log suppression to interactive commands, including workspace changes. Direct and SDK logger behavior outside that scope is unchanged.
- The TUI emits OSC 0 for `deplix` once and uses the terminal title stack where supported. On POSIX it also sets and restores `process.title`. Windows uses OSC because Node's Windows title setter affects the console title rather than the `node.exe` image name. Neither mechanism overrides a host-owned executable label.
- `tests/integration/agent-tui.test.ts` covers wheel parsing and viewport movement, one-time alternate-screen and title setup, newline-free redraws, resize, and terminal cleanup on exit, cancellation and a stream error.

### Actual VS Code integrated terminal

Verified in a new PowerShell terminal in the Deplix VS Code window. Launched the compiled CLI, selected the current workspace and Detection mode, ran `/scan`, `/dependencies`, `/project` and `/config`, then exercised the mouse wheel in both directions, PgUp/PgDn, slash palette open/close, Advanced AI mode, workspace switching to ZipDrop and terminal panel maximize/restore. Conversation content moved without exposing startup or palette frames. The composer, shortcuts and single footer stayed anchored. Exiting returned to the existing PowerShell prompt with its shell history intact. VS Code intercepted Ctrl+P in this setup, so slash input was used for the palette.

The tab still showed `node` under this VS Code configuration. This is the remaining host-level identity limitation. The installed shim and a horizontal GUI resize were not independently tested in this pass. For additional verification, repeat the same command sequence using the installed `deplix` command, toggle a VS Code sidebar to change the panel width, repeat slash then Escape, start `/scan` and immediately press Ctrl+C, then run `/config` and `/exit`. Check that the fixed rows remain in place, the cancelled scan does not poison subsequent commands, and the shell prompt returns.

The eight requested commands all exited 0 after the final lint correction. The full runs passed 1,202 tests across 58 files, with four existing Windows junction tests skipped by the sandbox. Coverage was 93.14% statements, 82.11% branches, 95.40% functions and 94.27% lines, above all four unchanged 80% gates. Remote CI was not run. No commit, push, publication or Phase 4 changes were made.

## Design and root causes

The prior dark palette used blue-grey base and raised surfaces and teal-tinted user messages. It also reset SGR after styled segments and cleared the screen using the host terminal background. That left blank cells and trailing regions at the host color. At reduced height, the logo and panel could exceed the shared row budget. The application now applies the viewport color before erasing rows, reapplies it after styled segments, repaints after screen invalidation, and reserves the rightmost column to avoid pending wrap. Exit resets SGR, bracketed paste and cursor visibility before returning to the original screen.

The interactive default uses black regardless of the host background, a `#1C1C1C` composer, neutral user and selection surfaces, teal Detection and purple Advanced AI. Workspace and mode descriptions sit directly on the base background. The existing five-row wordmark and compact fallback are intact. The layout trims decorative space before input and keeps the version in a single footer row. Basic-color, NO_COLOR and ASCII fallbacks remain supported. Explicit light renderer calls are still supported.

Scan reports use application classifications, standard technology capitalization, natural singular and plural counts, and separate web framework and CLI library labels. They use only the existing scanner result and progress data. The scanner, session protocol, direct CLI, SDK, permissions, package identity and runtime dependencies were preserved.

## Changes and tests

- `src/cli/tui/theme.ts`, `view.ts` and `app.ts` implement the palette, responsive layout and background-aware redraw.
- `src/agent/intelligence.ts` formats existing scanner results.
- Renderer and terminal tests cover the black viewport, neutral composer, selection colors, resize and restoration behavior, and one aligned footer. The size matrix covers 60, 80, 100, 120 and 160 columns at 14, 24, 30 and 40 rows. Report tests cover application classification, accurate counts and CLI library presentation.

Only the written brief was available in the attachment folder. The previous phase's PTY evidence and current builds supplied the visual comparison. The worktree retains the previously uncommitted Phase 3.4 and 3.4.1 work. No new terminal framework or runtime dependency was introduced.

## Visual verification

The built CLI ran under a real Windows pseudoconsole hosted from PowerShell. The capture resized the workspace and mode selectors, empty and active conversations, multiline draft, palette, and running ZipDrop scan. It exercised 60, 80, 100, 120 and 160 columns and 14, 24, 30 and 40 rows. Both sessions exited with code 0. The replay used a grey host background, checked that no host background leaked into the app, and verified one version footer on the last row of every reviewed frame.

The Deplix scan identified its CLI libraries. The read-only ZipDrop scan reported three applications, 77 dependencies, and Next.js, React and Express, then served a cached backend dependency request. Cancellation returned focus to the composer and a subsequent status request succeeded.

See [color ANSI replay](../.visual-review/phase-3-4-2/windows-conpty-frames.html) and [plain-text frames](../.visual-review/phase-3-4-2/windows-conpty-frames.txt). The artifacts are reconstructions of recorded terminal updates. VS Code's integrated terminal and the Windows Terminal application were not independently tested.

The built CLI also returned clean JSON for Deplix and ZipDrop. The built public SDK imported successfully and a newly constructed client stayed uninitialized.

## Final quality gates

| Command                 | Exit code |
| ----------------------- | --------: |
| `npm run typecheck`     |         0 |
| `npm run lint`          |         0 |
| `npm run format:check`  |         0 |
| `npm run test`          |         0 |
| `npm run test:coverage` |         0 |
| `npm run check`         |         0 |
| `npm run build`         |         0 |
| `npm pack --dry-run`    |         0 |

The final suite reported 1,198 passing and four skipped tests across 58 files. An earlier run during this phase with junction creation available passed all 1,202 tests. The automatic approval service rejected the final elevated rerun because of its usage limit. The final sandboxed runs therefore skipped the four existing junction cases. Coverage was 93.18% statements, 82.07% branches, 95.50% functions and 94.26% lines, above the four unchanged 80% thresholds.

Local implementation and the required commands passed. Full no-skip Phase 4 sign-off remains pending a final junction-enabled rerun. Remote CI did not run for these changes. The worktree is uncommitted, and no push, publication or Phase 4 changes were made.
