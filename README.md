# Deplix.ai

**Detect. Diagnose. Fix. Deploy.**

Deplix.ai is a local-first deployment intelligence agent for developers. It helps
teams find, understand and repair deployment problems across frontend
applications, backend services, databases, networking, containers, servers and
infrastructure.

> Status: Phase 2 complete (`0.1.0`). Deplix is not published to npm yet.
> The diagnostic engine, repair engine, AI providers and full AI agent are
> not implemented in this phase. The interactive CLI, workspace management,
> configuration interface, and command routing are implemented.

## The problem

Deployment failures are often spread across source files, build configuration,
environment variables, container definitions, network settings and hosting
configuration. The useful signal is scattered, error messages are incomplete and
the same avoidable mistakes are repeated across projects.

Deplix aims to provide one local-first tool that inspects a project, explains what
is likely to break, and offers safe, reviewable repairs.

## Planned modes

### Mode 1: Detection and basic fixes (free)

- Rule-based deployment diagnostics.
- Static source-code and configuration analysis.
- Deterministic, minor repairs with no AI model or API key.
- No mandatory internet connection for static analysis.
- No mandatory paid services.

### Mode 2: Advanced AI fixes

- Context-aware diagnosis for complex, multi-file problems.
- A controlled AI agent with explicit tool execution.
- Bring-your-own API key architecture.
- Planned providers: Gemini, Groq, OpenRouter, OpenAI, Anthropic and Ollama.
- User approval before modifying files or running sensitive operations.

Deplix is designed so that maintainers do not carry mandatory AI inference,
cloud hosting or database costs. AI features will always be opt-in and
bring-your-own-key.

## Current status (Phase 2.1)

Phase 1 implemented the core foundation:

- Strict TypeScript ESM package with a public SDK and CLI entry point.
- Validated, layered configuration with safe defaults.
- Centralized error handling and secret redaction utilities.
- A structured logger that is silent by default for SDK consumers.
- Cross-platform filesystem and project-boundary utilities.
- Foundational permission contracts that deny all privileged operations by default.
- Minimal CLI support for `deplix`, `deplix --help` and `deplix --version`.
- Unit and integration tests for all implemented modules.

Phase 2 implements the professional interactive CLI:

- Full interactive terminal interface with keyboard navigation.
- Main navigation menu with two primary product modes.
- Command routing for all planned commands (implemented and future).
- Workspace selection and management.
- Project information display with real metadata.
- Configuration viewing and validation.
- Permission confirmation interface components.
- Structured terminal output with consistent theming.
- Machine-readable JSON output mode.
- Non-interactive mode for CI/CD pipelines.
- Graceful cancellation handling (Ctrl+C).
- Terminal capability detection with fallbacks.
- Professional banner and visual identity.

Phase 2.1 adds corrections and refinements:

- Fixed interactive CLI launch bug (was showing help instead of menu).
- Fixed table border alignment and ANSI-aware text width calculations.
- Redesigned Project Information command with compact, readable layout.
- Improved terminal visual identity with consistent, restrained theme.
- Removed duplicate help content.
- Corrected all development phase references to match roadmap.
- Added regression tests for interactive launch and terminal rendering.

The following are explicitly not implemented yet:

- Diagnostic rules and the scanning engine (Phase 3).
- Automatic or AI-assisted repairs (Phase 5).
- Framework, database, container or infrastructure detection (Phase 3).
- AI providers, prompts and the AI agent (Phase 9–10).
- Dashboard and MCP server (later phases).
- Actual deployment diagnostics and repairs.

## Technology stack

- Node.js 22.13 or later
- TypeScript with strict type checking
- ESM modules
- Commander.js for the CLI
- Zod for runtime configuration validation
- Chalk for optional terminal colors
- @clack/prompts for interactive prompts
- ora for progress spinners
- cli-table3 for terminal tables
- figlet for ASCII banner
- Vitest for tests and coverage
- tsup for builds
- ESLint and Prettier for code quality

## Local development

```bash
npm install
npx tsx src/cli/index.ts --help
```

Build and run the compiled CLI:

```bash
npm run build
node dist/cli/index.js --help
```

Use the SDK from source during development with `tsx`, or build first and import
from `dist/`.

## CLI usage

### Interactive mode

```bash
node dist/cli/index.js
```

Launches the interactive menu with navigation for:

- Detection & Basic Fix (scanner: Phase 3, repairs: Phase 5)
- Advanced AI Fix (Phase 9–10)
- Project Information
- Configuration
- Change Workspace
- Help & Documentation

### Commands

```bash
deplix info                    # Show project information
deplix info --json             # Show project information as JSON
deplix config show             # View effective configuration
deplix config validate         # Validate configuration
deplix scan                    # Scan for deployment issues (Phase 3)
deplix fix --basic             # Run basic fixes (Phase 5)
deplix fix --ai                # Run AI-assisted fixes (Phase 9–10)
deplix verify                  # Verify repairs (Phase 6)
deplix rollback                # Rollback changes (Phase 6)
```

### Global options

| Option              | Description                                    |
| ------------------- | ---------------------------------------------- |
| `--project <path>`  | Project directory (default: current directory) |
| `--config <path>`   | Configuration file path                        |
| `--verbose`         | Verbose output                                 |
| `--quiet`           | Quiet output                                   |
| `--no-color`        | Disable color output                           |
| `--non-interactive` | Non-interactive mode                           |
| `--json`            | JSON output                                    |
| `--help`            | Show help                                      |
| `--version`         | Show version                                   |

### Examples

```bash
# Interactive mode (when TTY is available)
deplix

# Non-interactive project info
deplix info --non-interactive

# JSON output for automation
deplix info --json

# Validate configuration
deplix config validate

# Show help
deplix --help
```

## Development commands

| Command                  | Purpose                                        |
| ------------------------ | ---------------------------------------------- |
| `npm run dev`            | Run the CLI from TypeScript sources with `tsx` |
| `npm run build`          | Build the SDK and CLI with tsup                |
| `npm start`              | Run the compiled CLI                           |
| `npm test`               | Run the test suite once                        |
| `npm run test:watch`     | Run tests in watch mode                        |
| `npm run test:coverage`  | Run tests with V8 coverage                     |
| `npm run typecheck`      | Type-check source, tests and config files      |
| `npm run lint`           | Lint the repository with ESLint                |
| `npm run lint:fix`       | Lint and apply safe automatic fixes            |
| `npm run format`         | Format with Prettier                           |
| `npm run format:check`   | Verify formatting without writing files        |
| `npm run check`          | Run typecheck, lint, format check and tests    |
| `npm run prepublishOnly` | Run checks and a build before publishing       |

## SDK usage

The SDK is designed for programmatic use:

```typescript
import { Deplix } from "deplix";

const deplix = new Deplix({ projectPath: process.cwd() });
await deplix.initialize();

console.log(deplix.version);
console.log(deplix.config.logging.level);
console.log(deplix.projectInfo.hasPackageJson);
```

Initialization validates the project directory, loads `deplix.config.json` when
present and reads minimal package metadata. It does not scan the repository,
execute commands, modify files or contact external services.

`deplix.scan()` and `deplix.repair()` are present as future contracts and reject
with a "not implemented" error until the engines are added.

## Configuration

Deplix reads an optional project-level `deplix.config.json` and validates it at
runtime with Zod. Precedence, highest first:

1. Explicit runtime options passed to the SDK.
2. Project-level `deplix.config.json`.
3. Built-in defaults.

A missing configuration file is not an error. Unknown keys are rejected. Raw AI
API keys are never stored in project configuration; only the name of an
environment variable that holds a key may be referenced.

Example:

```json
{
  "logging": { "level": "info" },
  "ignoredDirectories": ["generated"],
  "repairs": { "mode": "basic", "requireApproval": true },
  "permissions": {
    "allowFileModification": false,
    "allowCommandExecution": false,
    "allowNetworkAccess": false,
    "allowAiTransmission": false
  }
}
```

## Architecture overview

```text
src/
├── cli/              Interactive CLI, commands, prompts, output, context
├── config/           Zod schemas and configuration loading
├── constants/        Shared product constants and version source
├── core/             Deplix SDK class and project metadata
├── errors/           Structured error types and safe error conversion
├── logging/          Configurable logger with injectable sink
├── security/         Secret redaction and foundational permissions
├── types/            Public configuration, diagnostic and repair contracts
└── utils/            Cross-platform filesystem and path utilities
```

See [docs/architecture.md](docs/architecture.md) for module boundaries,
configuration flow, error handling, logging, security and future integration
points.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening
a pull request. Development requires Node.js 22.13 or later.

## Security

See [SECURITY.md](SECURITY.md) for security principles, secret-handling guidance
and how to report a vulnerability responsibly.

## License

MIT. See [LICENSE](LICENSE).

## npm package naming note

The unscoped npm package name `deplix` is already registered. Our intended
branding remains:

- Product: Deplix.ai
- CLI executable: `deplix`
- SDK class: `Deplix`
- GitHub repository: Ved1030/Deplix

A possible future package name is `@deplix/cli`, but ownership and availability
of that npm scope have not been confirmed. Do not install `npx deplix` from the
public registry as that name currently belongs to another package.
