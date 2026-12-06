# Deplix.ai Architecture

This document describes the Deplix foundation, CLI, and Phase 3.4 terminal session. It covers the public SDK boundary and the integration points reserved for later phases.

The deployment diagnostic engine shares the scanner inventory and parsed metadata.
See the [diagnostic guide](diagnostics.md) for the rule lifecycle, public API, and reporting semantics.
Cross-file diagnostic observations carry supporting locations and the associated
application manifest where resolved. Shared script findings group when the
manifest path and missing script both match.
Diagnostic discovery applies compiled project ignore rules before parsing.
Scope classification runs before observations enter the root-cause groups.
Build references can promote explicitly deployed fixture or example evidence.
The standalone scanner retains its original discovery configuration.
Phase 4.3 imports the TypeScript parser lazily and caches extracted literal
imports for each diagnostic run. It reuses the scanner's parsed Docker
stages and the existing workspace inventory for linked findings.
Phase 4.3.1 compares supported Python constraints with stable numeric
release intervals and reuses parsed workspace and workflow metadata.
Cross-file diagnostics share a bounded, run-local index for component
identity, resolution state, and evidence provenance. See the
[relationship intelligence architecture](relationship-intelligence.md).

## Design goals

- Local-first operation with no mandatory network, cloud or paid service.
- Strict TypeScript with explicit module boundaries.
- Safe defaults: no file modification, command execution, network access or AI transmission without explicit permission.
- Small, testable modules with injected dependencies where isolation matters.
- No fake results for features that are not implemented.

## Current module responsibilities

### `src/constants`

Single source for product identity, package name, configuration filename, local state directory name, default ignored paths, supported severities and repair modes, AI provider identifiers, timeouts, maximum file size, exit codes and the default SDK log level. The package version is resolved from the nearest `package.json` at runtime so no independent version strings are maintained.

### `src/types`

Foundational contracts shared by the public SDK and future engines:

- Configuration: `DeplixConfig`, `DeplixOptions`, `DiagnosticSettings`, `RepairSettings`, `PermissionSettings`, `LoggingConfig`, `LogLevel`.
- Project: `ProjectInfo`, `ProjectArchitecture`, `FrameworkInfo`.
- Diagnostics: `DiagnosticSeverity`, `DiagnosticCategory`, `DiagnosticRuleMetadata`, `DiagnosticEvidence`, `DiagnosticFinding`, `ScanOptions`, `ScanResult`.
- Repairs: `RepairMode`, `RepairOptions`, `RepairProposal`, `FileChange`, `VerificationResult`.
- AI and permissions: `AiProviderId`, `AiProviderConfig`, `PermissionRequest`.

The diagnostic and repair types are contracts only. No engine implements them in Phase 1.

### `src/errors`

A `DeplixError` base class carries a machine-readable `ErrorCode`, an optional cause and optional structured details. Specialized errors cover invalid configuration, invalid project paths, filesystem failures, permission denial, unsupported features, unimplemented features and invalid input. `toErrorInfo()` converts unknown thrown values into safe, serializable data and passes messages through redaction.

### `src/security`

Foundational security utilities:

- `redactSecrets()` applies best-effort pattern redaction for authorization headers, bearer tokens, named keys/secrets/tokens/passwords, recognizable provider key formats and credentials embedded in connection URLs.
- `isSensitiveFieldName()` and `redactSensitiveFields()` identify common credential field names.
- `createDefaultPermissionSettings()` denies every privileged capability.
- `assertOperationAllowed()` enforces a permission setting for an operation.

Pattern redaction is explicitly not a guarantee of complete secret detection.

### `src/utils`

Cross-platform filesystem and path helpers:

- `normalizeProjectPath()`, `relativePathFrom()`, `toProjectRelativePath()`.
- `isWithinDirectory()` uses `path.relative`, not string prefixes.
- `assertWithinProject()` resolves symlinks and junctions, including missing descendants, before enforcing the project boundary.
- `validateProjectDirectory()` returns the canonical project root.
- `isDefaultIgnoredPath()` recognizes default-excluded files and directories.
- `safeReadText()` and `safeReadJson()` enforce regular-file checks and size limits and wrap parse failures in Deplix errors.

Ordinary filesystem operations use Node.js built-ins and never shell out.

### `src/config`

Zod schemas validate project configuration files, explicit overrides and the fully resolved configuration. The loader reads JSON only, never executes configuration code and never creates or modifies configuration files.

### `src/logging`

A `Logger` supports `debug`, `info`, `warn`, `error` and `silent` levels, optional ANSI colors, `NO_COLOR` and non-interactive output detection, and an injectable `LogSink` for testing. It redacts messages before writing and performs no remote logging or telemetry. The default level is `silent`, so SDK consumers see no output unless logging is explicitly enabled.

### `src/core`

`Deplix` is the public SDK class. The constructor only stores options. The asynchronous `initialize()` method validates the project directory, loads configuration, constructs the logger and reads minimal project metadata from `package.json`.

`readProjectInfo()` does not scan the repository or infer frameworks. It reads only safe package name and version fields.

### `src/agent`

The command registry defines supported requests, aliases, argument validation and planned capabilities. The agent session dispatches local commands, owns the cancellable scan lifecycle, and converts scanner intelligence into bounded conversation reports. Workspace changes invalidate the scanner cache. Reports from cached scans retain their workspace and timestamp. The agent can run independently of an interactive terminal.

### `src/cli`

The CLI architecture is organized into independent, testable modules:

**Interactive workspace (`src/cli/tui/`)**

- Presents a centered wordmark, workspace and mode selection, the persistent composer, a scrollable conversation and a searchable command palette.
- `view.ts` composes responsive frames from theme, cell, logo and conversation helpers; `theme.ts` resolves truecolor, 256-color, basic and no-color surfaces for light and dark terminals; `cells.ts` measures ANSI-aware and wide glyphs, wraps words and truncates safely.
- `input.ts` handles grapheme editing, bracketed paste, history and keyboard decoding. `app.ts` owns the terminal lifecycle, redraws, workspace changes, branch refresh and session interaction.
- Reads terminal input and dimensions, renders session state, and prioritizes terminal restoration during shutdown.
- Runs only on supported interactive terminals. Direct commands remain on the Commander route.
- The footer shows the workspace and optional Git branch from a bounded read of the workspace `.git/HEAD`, plus the installed version.

**Application Context (`src/cli/context.ts`)**

- `CliContext` provides controlled access to workspace, SDK instance, configuration, terminal capabilities, output renderer, logger, interaction mode, cancellation token, permissions, and version.
- Context is injectable for tests; workspace changes reinitialize SDK and configuration.

**Terminal Capabilities (`src/cli/utils/terminal.ts`)**

- Detects TTY availability, terminal dimensions, color support (basic/256/truecolor), Unicode support, dumb terminal, CI environment, `NO_COLOR`, `FORCE_COLOR`, `TERM_PROGRAM`.
- Provides `isInteractive()`, `shouldUseColor()`, `shouldUseUnicode()`, `getTerminalWidth()`.

**Output Rendering (`src/cli/output/`)**

- `HumanOutput`: professional terminal output with theming, banners, summaries, tables, progress indicators.
- `JsonOutput`: machine-readable responses with schema version, consistent envelope, secret redaction.
- Minimal output for non-interactive/JSON modes (no banners, no spinners).

**Legacy Prompt Helpers (`src/cli/prompts/`)**

- Built on `@clack/prompts` for keyboard-driven menus.
- Base prompt functions with cancellation support (`promptSelect`, `promptText`, `promptConfirm`).
- The earlier menu flow remains available to internal callers. Zero-argument CLI startup opens the Phase 3.4 workspace.
- Workspace selection and change flow.
- Configuration submenu (view, validate, inspect sections).
- AI provider selection (planned, not implemented).
- Permission confirmation interface (designed for future privileged operations).

**Command Router (`src/cli/router.ts`)**

- Extends Commander.js with subcommands: `scan`, `fix`, `info`, `config`, `verify`, `rollback`.
- Global options: `--project`, `--config`, `--verbose`, `--quiet`, `--no-color`, `--non-interactive`, `--json`.
- Handler/renderer pattern: commands return structured data, renderer produces human-readable output.
- Default renderer for unimplemented commands shows "not implemented" with planned phase.

**UI Components (`src/cli/ui/`)**

- `theme.ts`: semantic colors (primary, success, warning, error, info, ai), box/indicator characters with ASCII fallbacks.
- `banner.ts`: figlet-based ASCII banner with compact fallback for narrow terminals.
- `messages.ts`: info/success/warning/error/debug formatting, bullet/numbered lists, feature status.
- `spinner.ts`: ora-based spinner with cancellation integration and non-TTY fallback.
- `table.ts`: cli-table3 wrapper with theming and narrow-terminal handling.
- `summary.ts`: boxed/unboxed key-value panels, status indicators, progress bars.
- `status.ts`: status display with sections, boolean formatting, feature availability.
- `diagnostics.ts`: finding renderer for future diagnostic engine (severity grouping, evidence, location, repair availability).

**Flows (`src/cli/flows/` - via prompts)**

- Main menu loop with return-to-menu behavior.
- Basic Fix navigation (shows planned features).
- AI Fix navigation (shows planned providers and BYOK architecture).
- Project info display (real metadata from SDK).
- Configuration submenu (view, validate, inspect).
- Workspace change (validate, reinitialize SDK).

**Cancellation (`src/cli/utils/cancellation.ts`)**

- `CancellationToken` wrapper around `AbortController`.
- Process signal handlers (SIGINT, SIGTERM) with cleanup.
- `raceWithCancellation()` for async operations.

### `src/cli` (Phase 1)

A minimal Commander.js entry point. It provided `deplix`, `deplix --help` and `deplix --version`, returned deterministic exit codes and printed an introductory foundation message when run without arguments. It did not run diagnostics or claim that future features are implemented. The CLI is a separate build entry and is not imported by the SDK.

## Public SDK boundary

The public entry point is `src/index.ts`, built to `dist/index.js` with `dist/index.d.ts`. It exports:

- The `Deplix` class.
- Public configuration, diagnostic, repair and project contracts.
- Deplix error classes, error codes and safe error conversion.
- Supported product constants such as `VERSION`, `PRODUCT_NAME`, `DEFAULT_CONFIG_FILENAME` and `EXIT_CODES`.

Internal implementations such as the configuration loader, logger construction, filesystem helpers, schemas and security internals are not exported from the package root. They remain importable inside the repository for tests and future modules.

Importing the SDK has no side effects beyond reading the package version from `package.json`. It does not launch the CLI, display a banner, execute commands, scan the project or modify files.

## Configuration flow

1. The caller supplies `DeplixOptions` (`projectPath`, optional `config` and optional `logging`).
2. `Deplix.initialize()` validates and canonicalizes the project path.
3. `loadConfig()` starts from safe defaults.
4. If `deplix.config.json` exists in the project, it is read as JSON, validated against a strict Zod schema and applied.
5. Explicit runtime overrides are validated against a strict schema and applied last.
6. Default ignored directories and files are merged into the effective ignored lists.
7. The resolved configuration is validated once more before being exposed.

Precedence is therefore:

1. Explicit runtime options.
2. Project configuration file.
3. Default configuration.

Unknown keys, invalid types, raw AI credentials and invalid JSON produce `InvalidConfigurationError`. A missing file is ignored. Configuration is never written automatically.

## Error-handling flow

Expected failures raise a specialized `DeplixError` with a stable code. Errors retain their cause for debugging but user-facing conversion through `toErrorInfo()` returns only a name, code and redacted message. Core modules do not swallow errors silently. The CLI catches errors, prints a redacted message to standard error and returns a non-zero exit code where appropriate.

## Logging flow

1. `Deplix` starts with a silent logger so constructing an instance never writes output.
2. After configuration is loaded, `initialize()` creates a logger using the configured level and color preference.
3. The logger compares the requested level with its configured threshold.
4. Enabled messages are redacted, formatted with a level label and optional color, and written to the injected sink or the default stdout/stderr sink.
5. `NO_COLOR` and non-TTY output disable color.

The CLI can configure terminal output independently and does not depend on the SDK logger.

## CLI Interaction flow

1. CLI entry point parses global options and determines interaction mode (interactive/non-interactive/json).
2. Creates `CliContext` with workspace, terminal capabilities, output renderer, cancellation token.
3. Builds command hierarchy with handlers and renderers.
4. If no subcommand and interactive mode: runs the Phase 3.4 terminal agent workspace.
5. If subcommand: executes handler, renders result via renderer (human) or JSON output.
6. Cancellation token propagates Ctrl+C to all async operations.
7. Context disposal cleans up signal handlers.

## Security boundaries

- Configuration is parsed as JSON only.
- Secrets are referenced by environment variable name, not stored in project configuration.
- API keys, passwords, tokens, authorization headers and URL credentials are redacted from error and log text on a best-effort basis.
- Project paths are verified against a canonical root after symlink and junction resolution. Traversal and outside paths are rejected.
- Default scans exclude dependency, VCS, build, cache and coverage directories.
- File reads are limited by size and restricted to regular files.
- Default permissions deny file modification, command execution, network access and AI transmission.
- No telemetry, remote logging or automatic secret loading is implemented.

## Planned integration points

Later phases should integrate without changing the Phase 1 public contracts:

- **Scanner:** implement `Deplix.scan()` using `ScanOptions` and `ScanResult`, rule metadata and the existing path/ignore utilities. Rules belong under `src/rules` and detection helpers under `src/scanner` and `src/detectors`.
- **Repair engine:** implement `Deplix.repair()` using `RepairOptions`, `RepairProposal` and `FileChange`. Patches, rollback and transformations belong under `src/repair`.
- **Verification:** implement verification results under `src/verification`.
- **AI providers:** add provider adapters under `src/ai/providers`, reading keys from environment variables referenced by `AiProviderConfig.apiKeyEnvVar`.
- **AI agent and tools:** use the permission contracts and require explicit approval before file mutations, command execution, network access or AI transmission.
- **Reporters and CLI:** render findings and approved repairs through `src/reporters` and expand the Commander program under `src/cli/commands`.
- **Adapters and graph:** add project and infrastructure adapters under `src/adapters` and `src/graph` as requirements are finalized.

The permission manager, sandboxing and advanced secret detection will be expanded in those phases. Phase 1 utilities are intentionally minimal and should be hardened rather than bypassed.

## Terminal capability detection details

The CLI adapts to the environment:

| Capability | Detection                                                      | Fallback             |
| ---------- | -------------------------------------------------------------- | -------------------- |
| TTY        | `process.stdout.isTTY`                                         | Non-interactive mode |
| Width      | `process.stdout.columns`                                       | 80 columns           |
| Height     | `process.stdout.rows`                                          | 24 rows              |
| Color      | `COLORTERM`, `TERM`, `TERM_PROGRAM`, `FORCE_COLOR`, `NO_COLOR` | No color             |
| Unicode    | Platform, `TERM_PROGRAM`, `WT_SESSION`                         | ASCII characters     |
| CI         | `CI`, `GITHUB_ACTIONS`, `GITLAB_CI`                            | Non-interactive      |

In non-interactive mode: no prompts, no spinners, no banners, help shown for missing command.

In JSON mode: only JSON envelope to stdout, no ANSI, no prompts, no progress output.

## Exit codes

| Code | Name                  | Meaning                                |
| ---- | --------------------- | -------------------------------------- |
| 0    | SUCCESS               | Operation completed successfully       |
| 1    | FAILURE               | General failure                        |
| 2    | INVALID_INPUT         | Invalid arguments or options           |
| 3    | INVALID_PROJECT_PATH  | Project directory not found or invalid |
| 4    | INVALID_CONFIGURATION | Configuration validation failed        |
| 5    | NOT_IMPLEMENTED       | Feature not implemented                |
| 6    | PERMISSION_DENIED     | Operation not permitted                |
| 130  | CANCELLED             | Interrupted by SIGINT (Ctrl+C)         |

## JSON output contract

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

Error response:

```json
{
  "schemaVersion": 1,
  "command": "scan",
  "success": false,
  "data": null,
  "error": { "code": "NOT_IMPLEMENTED", "message": "...", "details": { ... } },
  "meta": { ... }
}
```

Secrets are redacted from all JSON output. No secrets in `data`, `error.details`, or `meta`.
