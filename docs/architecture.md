# Deplix.ai Architecture

This document describes the Phase 1 foundation. It covers the modules that
exist today, the public SDK boundary and the integration points reserved for
later phases.

## Design goals

- Local-first operation with no mandatory network, cloud or paid service.
- Strict TypeScript with explicit module boundaries.
- Safe defaults: no file modification, command execution, network access or AI
  transmission without explicit permission.
- Small, testable modules with injected dependencies where isolation matters.
- No fake results for features that are not implemented.

## Current module responsibilities

### `src/constants`

Single source for product identity, package name, configuration filename, local
state directory name, default ignored paths, supported severities and repair
modes, AI provider identifiers, timeouts, maximum file size, exit codes and the
default SDK log level. The package version is resolved from the nearest
`package.json` at runtime so no independent version strings are maintained.

### `src/types`

Foundational contracts shared by the public SDK and future engines:

- Configuration: `DeplixConfig`, `DeplixOptions`, `DiagnosticSettings`,
  `RepairSettings`, `PermissionSettings`, `LoggingConfig`, `LogLevel`.
- Project: `ProjectInfo`, `ProjectArchitecture`, `FrameworkInfo`.
- Diagnostics: `DiagnosticSeverity`, `DiagnosticCategory`,
  `DiagnosticRuleMetadata`, `DiagnosticEvidence`, `DiagnosticFinding`,
  `ScanOptions`, `ScanResult`.
- Repairs: `RepairMode`, `RepairOptions`, `RepairProposal`, `FileChange`,
  `VerificationResult`.
- AI and permissions: `AiProviderId`, `AiProviderConfig`, `PermissionRequest`.

The diagnostic and repair types are contracts only. No engine implements them in
Phase 1.

### `src/errors`

A `DeplixError` base class carries a machine-readable `ErrorCode`, an optional
cause and optional structured details. Specialized errors cover invalid
configuration, invalid project paths, filesystem failures, permission denial,
unsupported features, unimplemented features and invalid input.
`toErrorInfo()` converts unknown thrown values into safe, serializable data and
passes messages through redaction.

### `src/security`

Foundational security utilities:

- `redactSecrets()` applies best-effort pattern redaction for authorization
  headers, bearer tokens, named keys/secrets/tokens/passwords, recognizable
  provider key formats and credentials embedded in connection URLs.
- `isSensitiveFieldName()` and `redactSensitiveFields()` identify common
  credential field names.
- `createDefaultPermissionSettings()` denies every privileged capability.
- `assertOperationAllowed()` enforces a permission setting for an operation.

Pattern redaction is explicitly not a guarantee of complete secret detection.

### `src/utils`

Cross-platform filesystem and path helpers:

- `normalizeProjectPath()`, `relativePathFrom()`, `toProjectRelativePath()`.
- `isWithinDirectory()` uses `path.relative`, not string prefixes.
- `assertWithinProject()` resolves symlinks and junctions, including missing
  descendants, before enforcing the project boundary.
- `validateProjectDirectory()` returns the canonical project root.
- `isDefaultIgnoredPath()` recognizes default-excluded files and directories.
- `safeReadText()` and `safeReadJson()` enforce regular-file checks and size
  limits and wrap parse failures in Deplix errors.

Ordinary filesystem operations use Node.js built-ins and never shell out.

### `src/config`

Zod schemas validate project configuration files, explicit overrides and the
fully resolved configuration. The loader reads JSON only, never executes
configuration code and never creates or modifies configuration files.

### `src/logging`

A `Logger` supports `debug`, `info`, `warn`, `error` and `silent` levels,
optional ANSI colors, `NO_COLOR` and non-interactive output detection, and an
injectable `LogSink` for testing. It redacts messages before writing and performs
no remote logging or telemetry. The default level is `silent`, so SDK consumers
see no output unless logging is explicitly enabled.

### `src/core`

`Deplix` is the public SDK class. The constructor only stores options. The
asynchronous `initialize()` method validates the project directory, loads
configuration, constructs the logger and reads minimal project metadata from
`package.json`.

`readProjectInfo()` does not scan the repository or infer frameworks. It reads
only safe package name and version fields.

### `src/cli`

A minimal Commander.js entry point. It provides `deplix`, `deplix --help` and
`deplix --version`, returns deterministic exit codes and prints an introductory
foundation message when run without arguments. It does not run diagnostics or
claim that future features are implemented. The CLI is a separate build entry and
is not imported by the SDK.

## Public SDK boundary

The public entry point is `src/index.ts`, built to `dist/index.js` with
`dist/index.d.ts`. It exports:

- The `Deplix` class.
- Public configuration, diagnostic, repair and project contracts.
- Deplix error classes, error codes and safe error conversion.
- Supported product constants such as `VERSION`, `PRODUCT_NAME`,
  `DEFAULT_CONFIG_FILENAME` and `EXIT_CODES`.

Internal implementations such as the configuration loader, logger construction,
filesystem helpers, schemas and security internals are not exported from the
package root. They remain importable inside the repository for tests and future
modules.

Importing the SDK has no side effects beyond reading the package version from
`package.json`. It does not launch the CLI, display a banner, execute commands,
scan the project or modify files.

## Configuration flow

1. The caller supplies `DeplixOptions` (`projectPath`, optional `config` and
   optional `logging`).
2. `Deplix.initialize()` validates and canonicalizes the project path.
3. `loadConfig()` starts from safe defaults.
4. If `deplix.config.json` exists in the project, it is read as JSON, validated
   against a strict Zod schema and applied.
5. Explicit runtime overrides are validated against a strict schema and applied
   last.
6. Default ignored directories and files are merged into the effective ignored
   lists.
7. The resolved configuration is validated once more before being exposed.

Precedence is therefore:

1. Explicit runtime options.
2. Project configuration file.
3. Default configuration.

Unknown keys, invalid types, raw AI credentials and invalid JSON produce
`InvalidConfigurationError`. A missing file is ignored. Configuration is never
written automatically.

## Error-handling flow

Expected failures raise a specialized `DeplixError` with a stable code. Errors
retain their cause for debugging but user-facing conversion through
`toErrorInfo()` returns only a name, code and redacted message. Core modules do
not swallow errors silently. The CLI catches errors, prints a redacted message to
standard error and returns a non-zero exit code where appropriate.

## Logging flow

1. `Deplix` starts with a silent logger so constructing an instance never writes
   output.
2. After configuration is loaded, `initialize()` creates a logger using the
   configured level and color preference.
3. The logger compares the requested level with its configured threshold.
4. Enabled messages are redacted, formatted with a level label and optional color,
   and written to the injected sink or the default stdout/stderr sink.
5. `NO_COLOR` and non-TTY output disable color.

The CLI can configure terminal output independently and does not depend on the
SDK logger.

## Security boundaries

- Configuration is parsed as JSON only.
- Secrets are referenced by environment variable name, not stored in project
  configuration.
- API keys, passwords, tokens, authorization headers and URL credentials are
  redacted from error and log text on a best-effort basis.
- Project paths are verified against a canonical root after symlink and junction
  resolution. Traversal and outside paths are rejected.
- Default scans exclude dependency, VCS, build, cache and coverage directories.
- File reads are limited by size and restricted to regular files.
- Default permissions deny file modification, command execution, network access
  and AI transmission.
- No telemetry, remote logging or automatic secret loading is implemented.

## Planned integration points

Later phases should integrate without changing the Phase 1 public contracts:

- **Scanner:** implement `Deplix.scan()` using `ScanOptions` and `ScanResult`,
  rule metadata and the existing path/ignore utilities. Rules belong under
  `src/rules` and detection helpers under `src/scanner` and `src/detectors`.
- **Repair engine:** implement `Deplix.repair()` using `RepairOptions`,
  `RepairProposal` and `FileChange`. Patches, rollback and transformations belong
  under `src/repair`.
- **Verification:** implement verification results under `src/verification`.
- **AI providers:** add provider adapters under `src/ai/providers`, reading keys
  from environment variables referenced by `AiProviderConfig.apiKeyEnvVar`.
- **AI agent and tools:** use the permission contracts and require explicit
  approval before file mutations, command execution, network access or AI
  transmission.
- **Reporters and CLI:** render findings and approved repairs through
  `src/reporters` and expand the Commander program under `src/cli/commands`.
- **Adapters and graph:** add project and infrastructure adapters under
  `src/adapters` and `src/graph` as requirements are finalized.

The permission manager, sandboxing and advanced secret detection will be expanded
in those phases. Phase 1 utilities are intentionally minimal and should be
hardened rather than bypassed.
