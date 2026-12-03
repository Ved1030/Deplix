# Deplix.ai CLI Reference

This document describes the command-line interface for Deplix.ai Phase 2.1.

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

- **Interactive mode** – Keyboard-driven menu system for guided workflows.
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
| **Interactive**     | TTY available, no `--non-interactive`/`--json` | Full menu system, prompts, spinners, banners               |
| **Non-interactive** | No TTY, or `--non-interactive`                 | No prompts, shows help for missing command, minimal output |
| **JSON**            | `--json`                                       | Machine-readable JSON only, no ANSI, no prompts            |

### Interactive Mode

```bash
deplix
```

Launches the main menu with navigation for all features. Requires a TTY (interactive terminal).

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

### `deplix` (Interactive Menu)

Launches the interactive main menu when run without arguments in a TTY.

```
DEPLIX.AI

Detect. Diagnose. Fix. Deploy.

Version: 0.1.0
Local-first | Open Source

Current workspace:
/path/to/project

What would you like to do?

> Detection & Basic Fix       [FREE]
  Advanced AI Fix            [BYOK]
  Project Information
  Configuration
  Change Workspace
  Help & Documentation
  Exit

Use arrow keys to navigate.
Press Enter to select.
Press Ctrl+C to exit.
```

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

### Main Menu

Navigate with arrow keys (↑/↓), select with Enter, cancel with Escape or Ctrl+C.

```
> Detection & Basic Fix       [FREE]
  Advanced AI Fix            [BYOK]
  Project Information
  Configuration
  Change Workspace
  Help & Documentation
  Exit
```

### Submenus

Each submenu follows the same pattern:

- Clear section heading
- Numbered or bulleted options
- "Return to main menu" or "Back" option
- Press Escape/Ctrl+C to go back

### Workspace Change

```
Current workspace: /path/to/project

Enter new project directory path:
> /new/project/path
```

Validates the path exists, is a directory, and is accessible. Reinitializes SDK and configuration on success. Returns to previous workspace on failure.

### Cancellation

- **Escape** – Return to previous menu / cancel current prompt
- **Ctrl+C** – Cancel current operation, return to menu (or exit from main menu)
- **Ctrl+C twice** – Force exit (if operation doesn't respond)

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
| Interactive CLI                 | ✅ Implemented     | Phase 2       |
| Workspace management            | ✅ Implemented     | Phase 2       |
| Project information             | ✅ Implemented     | Phase 2       |
| Configuration view/validate     | ✅ Implemented     | Phase 2       |
| Permission interface components | ✅ Implemented     | Phase 2       |
| JSON output                     | ✅ Implemented     | Phase 2       |
| Non-interactive mode            | ✅ Implemented     | Phase 2       |
| Cancellation handling           | ✅ Implemented     | Phase 2       |
| Terminal capability detection   | ✅ Implemented     | Phase 2       |
| Deployment scanning             | ❌ Not implemented | Phase 3       |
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
