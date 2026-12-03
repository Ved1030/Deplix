# Changelog

All notable changes to Deplix.ai are documented in this file.

The format is based on Keep a Changelog and this project adheres to semantic
versioning once releases begin.

## [Unreleased]

### Added (Phase 2.1 - CLI Corrections and Usability Refinement)

- **Fixed interactive CLI launch bug**: Root command now launches interactive menu
  instead of showing help when run without arguments in a TTY.
- **Fixed table border alignment**: ANSI-aware visible width calculations for
  proper padding and alignment in summary panels.
- **Redesigned Project Information command**: Compact, borderless layout with
  clear section headings (Project, Runtime, Configuration, Permissions, Feature
  availability).
- **Improved terminal visual identity**: Consistent restrained theme (cyan primary,
  green success, amber warning, red error, violet AI), reduced dim styling,
  better light/dark theme compatibility.
- **Removed duplicate help content**: Commander.js auto-generates Options section;
  removed redundant "Global options" from help text.
- **Corrected all development phase references**: Updated to match official roadmap
  (Phase 3–15) across CLI help, feature availability, NOT_IMPLEMENTED errors,
  interactive menus, constants, README, CHANGELOG, architecture docs, and CLI reference.
- **Centralized feature availability metadata**: Single source of truth in router.ts
  for feature phases, used by info command and JSON output.
- **Added regression tests**: Interactive launch, terminal rendering, ANSI-aware
  alignment, Unicode/ASCII fallback, narrow terminal handling, long paths, help
  duplication, phase references, config source reporting.

### Added (Phase 2 - Professional Interactive CLI)

- **Interactive terminal interface** with keyboard-driven navigation using
  `@clack/prompts`. Main menu with two primary product modes (Detection &
  Basic Fix, Advanced AI Fix), workspace management, project information,
  configuration submenu, help, and exit.
- **Command routing** with Commander.js: `info`, `config` (show, validate),
  `scan`, `fix`, `verify`, `rollback`. Global options: `--project`,
  `--config`, `--verbose`, `--quiet`, `--no-color`, `--non-interactive`, `--json`.
- **Terminal capability detection**: TTY, dimensions, color support
  (basic/256/truecolor), Unicode, dumb terminal, CI environment,
  `NO_COLOR`/`FORCE_COLOR`. Graceful fallbacks for all capabilities.
- **Professional terminal output**: ASCII banner (figlet with compact fallback),
  semantic color theme (primary cyan, success green, warning amber, error red,
  AI violet), box-drawing characters with ASCII fallback, consistent spacing.
- **Human-readable renderer**: summaries, tables, status indicators, progress
  bars, spinners (ora with cancellation), feature status lines, empty states,
  not-implemented messages.
- **JSON output mode**: Schema-versioned envelope (`schemaVersion: 1`), success/
  error responses, secret redaction, no ANSI/prompts/spinners.
- **Non-interactive mode**: Auto-detected when TTY unavailable or `--non-interactive`
  flag used. No prompts, no spinners, no banners, help shown for missing command.
- **Workspace management**: View current workspace, enter new project path,
  validate directory, reinitialize SDK and configuration on change, preserve
  previous workspace on failure.
- **Configuration interface**: View effective configuration, view source
  precedence, validate, inspect logging/ignored/permissions/AI sections.
- **Permission confirmation components**: Reusable prompt interface for file
  modification, command execution, network access, AI transmission. Default-deny,
  cancellation = denial, no persistent bypass.
- **Cancellation handling**: `CancellationToken` (AbortController wrapper),
  SIGINT/SIGTERM signal handlers, `raceWithCancellation`, spinner cleanup,
  menu return on Ctrl+C, forced exit on repeated Ctrl+C.
- **Diagnostic output renderer**: Finding renderer with severity grouping,
  location formatting, evidence display, repair availability, confidence.
- **CLI application context**: Injector for workspace, SDK, config, terminal,
  output, logger, interaction mode, cancellation, permissions, version.
- **Comprehensive test coverage**: Unit tests for menus, prompts, commands,
  routing, workspace, config, permissions, output, cancellation, terminal
  capabilities. Integration tests for compiled CLI.

### Added (Phase 1 - Core Foundation)

- Initial Phase 1 foundation for Deplix.ai.
- Strict TypeScript ESM configuration for Node.js 22.13 and later.
- Public SDK entry point exporting the `Deplix` class, configuration contracts,
  diagnostic and repair contracts, error classes and supported constants.
- Minimal Commander.js CLI with `deplix`, `deplix --help` and `deplix --version`.
- Zod-based configuration management with defaults, optional
  `deplix.config.json`, explicit overrides and documented precedence.
- Centralized structured error system with machine-readable codes, causes and
  safe conversion of unknown thrown values.
- Secret redaction utilities for common credential patterns and sensitive field
  names, with documented detection limits.
- Foundational permission contracts that deny privileged operations by default.
- Cross-platform filesystem and path utilities with project boundary enforcement
  and symlink/junction resolution.
- Configurable logger with levels, optional colors, `NO_COLOR` support and an
  injectable output sink. The SDK logger is silent by default.
- Project metadata reader for safe package information without repository
  scanning.
- tsup build producing an ESM SDK, CLI executable and TypeScript declarations.
- Vitest unit and integration tests with V8 coverage.
- MIT license, security policy, contribution guide and architecture
  documentation.

### Planned (Future Phases)

- Phase 3: Project intelligence and scanner (diagnostic rule engine, static analysis).
- Phase 4: Diagnostic and detection engine.
- Phase 5: Basic automatic repair engine.
- Phase 6: Verification and rollback.
- Phase 7: Infrastructure intelligence.
- Phase 8: Environment comparison.
- Phase 9: AI provider integration.
- Phase 10: Advanced AI agent.
- Phase 11: Security hardening.
- Phase 12: Reporting and SDK.
- Phase 13: CI/CD integration.
- Phase 14: Testing and optimization.
- Phase 15: Documentation and release.
