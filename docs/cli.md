# Deplix.ai CLI Reference

See the [diagnostic guide](diagnostics.md) for `diagnose`, `rules`, JSON output,
workspace filters, and terminal-agent requests.
Use `/explain <finding-id>` to inspect the supporting locations for a finding
with evidence from multiple files.
Use `deplix diagnose --scope all` for development and test observations and
`/diagnostic-status` for the reasons behind a partial report.
Ask “Show dependency issues”, “Check my environment configuration”, or
“Show runtime compatibility problems” to run the corresponding local checks.
“Check workspace dependencies” and “Check Python runtime compatibility”
select the dependency and runtime categories respectively.

## Table of Contents

1. [Overview](#overview)
2. [Installation](#installation)
3. [Interaction Modes](#interaction-modes)
4. [Commands](#commands)
5. [Global Options](#global-options)
6. [Exit Codes](#exit-codes)
7. [JSON Output](#json-output)
8. [Interactive Navigation](#interactive-navigation)
9. [Terminal Compatibility](#terminal-compatibility)
10. [Current Feature Availability](#current-feature-availability)

## Overview

Deplix.ai provides a professional CLI for deployment intelligence. The CLI has two primary interfaces:

- **Interactive mode** – Terminal agent workspace with a persistent composer and command palette.
- **Command mode** – Direct subcommand execution for automation and scripting.

The CLI executable is `deplix`. During local development, run the compiled CLI:

```bash
npm run build
node dist/cli/index.js [options] [command]
```

## Installation

Deplix is not published to the public npm registry under the name `deplix` (that name is already registered). Use the locally compiled CLI or an isolated local package installation for development and verification.

```bash
# Clone and build
git clone https://github.com/Ved1030/Deplix.git
cd Deplix
npm install
npm run build

# Run locally compiled CLI
node dist/cli/index.js --help
```

Do not install `npx deplix` from the public registry.

## Interaction Modes

The CLI automatically detects the appropriate interaction mode:

| Mode                | Trigger                                        | Behavior                                                   |
| ------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| **Interactive**     | TTY available, no `--non-interactive`/`--json` | Agent workspace, prompts, scanner progress, reports        |
| **Non-interactive** | No TTY, or `--non-interactive`                 | No prompts, shows help for missing command, minimal output |
| **JSON**            | `--json`                                       | Machine-readable JSON only, no ANSI, no prompts            |

### Interactive Mode

```bash
deplix
```

Launches the interactive workspace with navigation for local commands. Requires a TTY (interactive terminal).

### Non-interactive Mode

```bash
deplix info --non-interactive
deplix --non-interactive
```

In non-interactive mode without a subcommand, the CLI displays concise help. All commands produce structured output suitable for scripts.

### JSON Mode

```bash
deplix info --json
deplix config show --json
```

Produces a single JSON response to stdout. No banners, prompts, spinners, or ANSI escape sequences. Errors are included in the JSON envelope.

## Commands

### `deplix` (Interactive Workspace)

Launches the terminal agent workspace when run without arguments in a TTY.

```
              ████  █████ ████  █     █████ █   █     ███  █████
              █   █ █     █   █ █       █    █ █     █   █   █
              █   █ ████  ████  █       █     █      █████   █
              █   █ █     █     █       █    █ █     █   █   █
              ████  █████ █     █████ █████ █   █ ██ █   █ █████

                        Detect. Diagnose. Fix. Deploy.

   Select a workspace
   Current  /path/to/project

   ›  Use current workspace
      Enter another workspace path
      Exit Deplix
```

Choose a workspace, then a working mode. The agent workspace keeps the composer
at the bottom and renders reports inline. See
[Interactive Navigation](#interactive-navigation) for keys and commands.

### `deplix info`

Shows verified project information.

```bash
deplix info
deplix info --json
deplix info --non-interactive
```

**Output sections:**

- Project (path, package name, version, package.json presence)
- Runtime (Node.js version, platform, architecture)
- Configuration (source, validation status, log level, color, repair mode, approval requirement)
- Permissions (file modification, command execution, network access, AI transmission)
- CLI Status (version, interaction mode, TTY, color support)
- Feature Availability (implemented vs. planned phases)

### `deplix config`

Configuration management commands.

```bash
deplix config              # Interactive configuration menu
deplix config show         # View effective configuration
deplix config validate     # Validate configuration
```

#### `deplix config show`

Displays the complete resolved configuration with all defaults applied.

#### `deplix config validate`

Validates the configuration and reports success or specific errors.

### `deplix scan` (Not Implemented)

```bash
deplix scan
deplix scan --basic
deplix scan --json
```

**Status:** Planned for Phase 3. Returns `NOT_IMPLEMENTED` error with planned phase.

### `deplix fix` (Not Implemented)

```bash
deplix fix --basic
deplix fix --ai
deplix fix --json
```

**Options:**

- `--basic` – Rule-based deterministic fixes (Phase 5)
- `--ai` – AI-assisted fixes (Phase 9–10)

**Status:** Planned. Returns `NOT_IMPLEMENTED` error with planned phase.

### `deplix verify` (Not Implemented)

```bash
deplix verify
```

**Status:** Planned for Phase 6.

### `deplix rollback` (Not Implemented)

```bash
deplix rollback
```

**Status:** Planned for Phase 6.

### `deplix --help`

Displays help for the CLI or a specific command.

```bash
deplix --help
deplix info --help
deplix config --help
```

### `deplix --version`

Prints the version and exits.

```bash
deplix --version
# Output: 0.1.0
```

## Global Options

| Option              | Short | Description                   | Default                         |
| ------------------- | ----- | ----------------------------- | ------------------------------- |
| `--project <path>`  | `-p`  | Project directory             | Current working directory       |
| `--config <path>`   | `-c`  | Configuration file path       | `deplix.config.json` in project |
| `--verbose`         |       | Verbose output                | false                           |
| `--quiet`           |       | Suppress non-essential output | false                           |
| `--no-color`        |       | Disable ANSI color output     | false                           |
| `--non-interactive` |       | Run in non-interactive mode   | Auto-detected                   |
| `--json`            |       | Output JSON only              | false                           |
| `--help`            | `-h`  | Show help                     |                                 |
| `--version`         | `-v`  | Show version                  |                                 |

### Option Precedence

1. Explicit CLI flags (highest)
2. Environment variables (where applicable)
3. Project configuration file
4. Built-in defaults

### Contradictory Options

- `--json` implies `--non-interactive` and `--no-color`
- `--quiet` and `--verbose` cannot be used together (last wins)
- `--project` and `--config` paths are validated for existence and accessibility

## Exit Codes

| Code | Constant                          | Description                            |
| ---- | --------------------------------- | -------------------------------------- |
| 0    | `EXIT_CODES.success`              | Operation completed successfully       |
| 1    | `EXIT_CODES.failure`              | General failure                        |
| 2    | `EXIT_CODES.invalidInput`         | Invalid arguments or options           |
| 3    | `EXIT_CODES.invalidProjectPath`   | Project directory not found or invalid |
| 4    | `EXIT_CODES.invalidConfiguration` | Configuration validation failed        |
| 5    | `EXIT_CODES.notImplemented`       | Feature not implemented                |
| 6    | `EXIT_CODES.permissionDenied`     | Operation not permitted                |
| 130  | —                                 | Interrupted by SIGINT (Ctrl+C)         |

Exit code 130 follows POSIX convention for SIGINT termination.

## JSON Output

All commands support `--json` for machine-readable output.

### Response Envelope

```json
{
  "schemaVersion": 1,
  "command": "info",
  "success": true,
  "data": { ... },
  "error": null,
  "meta": { ... }
}
```

### Error Response

```json
{
  "schemaVersion": 1,
  "command": "scan",
  "success": false,
  "data": null,
  "error": {
    "code": "NOT_IMPLEMENTED",
    "message": "scan (planned for Phase 3) is not implemented yet. Planned for Phase 3.",
    "details": { "feature": "scan", "plannedPhase": "Phase 3" }
  },
  "meta": { "notImplemented": true }
}
```

### Guarantees

- Exactly one valid JSON object per stdout (when `--json` used)
- No ANSI escape sequences
- No banners, prompts, or spinner output
- Secrets redacted from all fields
- `stderr` used only for human-readable diagnostic logging (not in JSON mode)
- Consistent exit codes regardless of output mode

## Interactive Navigation

### Startup

Deplix opens a centered workspace with the DEPLIX.AI wordmark, tagline and
workspace picker. The footer shows the workspace, optional Git branch, and
version. The welcome screen does not start a scan.

```
Select a workspace
Current  /path/to/project
>  Use current workspace
   Enter another workspace path
   Exit Deplix
```

Use **Up/Down** and **Enter** to select. Choosing another workspace opens a
path entry overlay; the path is validated and the SDK is reinitialized on
success. **Esc** returns without changing the workspace.

### Working Mode

After workspace selection, choose a mode:

- **Detection & Basic Fix** uses the local rule engine and requires no API key.
- **Advanced AI Agent** keeps local commands available and shows provider
  execution as planned.

The selected mode is shown in the composer metadata. **Ctrl+T** reopens the
mode selector during a session; it is blocked while an operation is running.

### Conversation

The empty session centers the wordmark and composer. After the first request,
the composer moves to the bottom and responses scroll above it. **Enter**
submits, **Ctrl+J** or **Alt+Enter** inserts a new
line, and bracketed paste remains a single editable draft. **Up/Down** recalls
submitted commands, **PgUp/PgDn** moves through conversation history, and
**Ctrl+L** redraws. **Ctrl+C** cancels an active scan or exits when idle.

Try requests such as **Scan my project**, **Show my backend dependencies**,
**Inspect Docker configuration**, or **Show my environment references**.
Reports show real progress and cached scan timestamps.

### Command Palette

Press **Ctrl+P** or type **/** to search commands by name, description or alias.
**Up/Down** moves the selection, **Tab** completes a command into the composer,
and **Enter** runs it. Commands planned for later phases appear with their
phase and cannot execute. **Esc** closes the palette.

### Cancellation

- **Escape** closes an overlay, returns to the previous screen, or clears the composer
- **Ctrl+C** cancels the active scan, or exits when the session is idle
- Shutdown cancels active work, restores raw input, bracketed paste and the cursor

## Terminal Compatibility

| Terminal             | Interactive | Colors    | Unicode | Notes           |
| -------------------- | ----------- | --------- | ------- | --------------- |
| Windows CMD          | Yes         | Basic     | No      | ASCII fallback  |
| Windows PowerShell   | Yes         | Basic     | No      | ASCII fallback  |
| Windows Terminal     | Yes         | TrueColor | Yes     | Full support    |
| Linux (bash/zsh)     | Yes         | TrueColor | Yes     | Full support    |
| macOS (Terminal.app) | Yes         | TrueColor | Yes     | Full support    |
| macOS (iTerm2)       | Yes         | TrueColor | Yes     | Full support    |
| VS Code Terminal     | Yes         | TrueColor | Yes     | Full support    |
| CI (GitHub Actions)  | No          | No        | No      | Non-interactive |
| Docker (no TTY)      | No          | No        | No      | Non-interactive |

### Feature Detection

- **TTY**: `process.stdout.isTTY`
- **Colors**: `COLORTERM`, `TERM`, `TERM_PROGRAM`, `FORCE_COLOR`, `NO_COLOR`
- **Unicode**: Platform + `TERM_PROGRAM` + `WT_SESSION`
- **CI**: `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`

### Fallbacks

- No TTY → Non-interactive mode
- No color support → ASCII-only output
- No Unicode → Box-drawing characters replaced with `+`, `-`, `|`
- Narrow terminal (< 60 cols) → Compact banner, unboxed summaries

## Current Feature Availability

| Feature                         | Status             | Planned Phase |
| ------------------------------- | ------------------ | ------------- |
| Interactive terminal workspace  | ✅ Implemented     | Phase 3.4     |
| Workspace management            | ✅ Implemented     | Phase 2       |
| Project information             | ✅ Implemented     | Phase 2       |
| Configuration view/validate     | ✅ Implemented     | Phase 2       |
| Permission interface components | ✅ Implemented     | Phase 2       |
| JSON output                     | ✅ Implemented     | Phase 2       |
| Non-interactive mode            | ✅ Implemented     | Phase 2       |
| Cancellation handling           | ✅ Implemented     | Phase 2       |
| Terminal capability detection   | ✅ Implemented     | Phase 2       |
| Project intelligence scanning   | ✅ Implemented     | Phase 3       |
| Basic fixes                     | ❌ Not implemented | Phase 5       |
| AI-assisted fixes               | ❌ Not implemented | Phase 9–10    |
| Verification                    | ❌ Not implemented | Phase 6       |
| Rollback                        | ❌ Not implemented | Phase 6       |
| Framework detection             | ❌ Not implemented | Phase 3       |
| Database detection              | ❌ Not implemented | Phase 3       |
| Docker detection                | ❌ Not implemented | Phase 3       |
| AI provider integration         | ❌ Not implemented | Phase 9–10    |

### Planned AI Providers

| Provider      | Type  | API Key Required | Notes                |
| ------------- | ----- | ---------------- | -------------------- |
| Google Gemini | Cloud | Yes              | Generous free tier   |
| Groq          | Cloud | Yes              | Ultra-fast inference |
| OpenRouter    | Cloud | Yes              | 100+ models unified  |
| OpenAI        | Cloud | Yes              | GPT models           |
| Anthropic     | Cloud | Yes              | Claude models        |
| Ollama        | Local | No               | Local LLM execution  |

**BYOK = Bring Your Own Key** – Deplix does not fund or provide API keys. Provider availability, quotas, and pricing vary.
