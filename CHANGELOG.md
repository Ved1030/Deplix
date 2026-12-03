# Changelog

All notable changes to Deplix.ai are documented in this file.

The format is based on Keep a Changelog and this project adheres to semantic
versioning once releases begin.

## [Unreleased]

### Added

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

### Planned

- Diagnostic rule engine and static analysis.
- Deterministic repair engine.
- Advanced AI providers and controlled AI agent.
- Interactive CLI workflows, dashboard and MCP server.
