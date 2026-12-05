# Deplix.ai

**Detect. Diagnose. Fix. Deploy.**

Deplix.ai is a local-first deployment intelligence agent for developers. It helps
teams find, understand and repair deployment problems across frontend
applications, backend services, databases, networking, containers, servers and
infrastructure.

> v0.1.0 includes read-only deployment diagnostics in the CLI, terminal agent,
> and SDK. See the [diagnostic guide](docs/diagnostics.md) and
> [Phase 4 implementation report](docs/phase-4-report.md).
> See the [Phase 4.1 report](docs/phase-4.1-report.md) for cross-file diagnostics and acceptance status.
> See the [Phase 4.2 report](docs/phase-4.2-report.md) for production scopes, linked checks, and validation.
> See the [Phase 4.3 report](docs/phase-4.3-report.md) for application and infrastructure diagnostics.
> See the [Phase 4.3.1 report](docs/phase-4.3.1-report.md) for diagnostic coverage and open acceptance work.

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

## Current status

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

Phase 3 implements the Project Intelligence and Automatic Scanner Engine:

- Recursive workspace discovery with configurable ignore rules (`.gitignore`, `.deplixignore`, defaults).
- Multi-language detection (TypeScript, JavaScript, Python, CSS, HTML, Shell, etc.) by file extensions.
- Framework detection with dependency/config evidence: React, Vue, Next.js, Express, Fastify, NestJS, etc.
- **CLI framework detection**: Commander, @clack/prompts, Yargs, Oclif, Caporal, Vorpal.
- Runtime detection (Node.js via package.json engines, .nvmrc, .node-version).
- Package manager detection with lockfile evidence (npm, pnpm, Yarn, Bun).
- Dependency analysis with heuristic usage detection (CLI frameworks, build tools, test tools).
- Docker/container analysis (Dockerfile stages, Compose services, exposed ports, volumes).
- Infrastructure detection: Nginx, Docker Compose, Railway, Nixpacks, Render, Fly.io.
- Project classification: CLI, SDK, Frontend, Backend, Full-stack, Worker, Library, Shared Package, Workspace Coordinator, Infrastructure-only.
- **Multi-application dependency aggregation**: project-level dependencies include all discovered applications plus root.
- **Application ownership tracking**: each dependency knows its owning application.
- Environment intelligence: referenced/declared variables, `.env*` files, public-prefixed variable tracking, declaration discovery status.
- **Accurate terminology**: "Public-prefixed variables" instead of "Values exposed"; no false exposure claims.
- Secret-safe JSON output with recursive redaction preserving legitimate structure.
- **Unified CLI rendering**: identical scanner output for interactive and direct scan commands.
- Accurate scan statistics (files discovered, parsed, scanned for env, unique inspected, detectors executed).
- **Docker Compose database detection**: PostgreSQL, MySQL, MariaDB, MongoDB, Redis, Valkey from service images.
- **Evidence-based application classification**: Next.js with API routes → fullstack; without → frontend; CLI frameworks → CLI; workspace coordinators → workspace-coordinator.
- **Secret safety**: synthetic secret-canary tests verify no secrets leak in any output.

Phase 4 adds `deplix diagnose`, `deplix rules`, and typed SDK reports.
Diagnostics reuse the scanner and provide evidence, explanations, and suggested actions.

Planned capabilities include the following.

- Automatic or AI-assisted repairs (Phase 5).
- AI providers, prompts and the AI agent (Phase 9–10).
- Dashboard and MCP server (later phases).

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

Deplix opens with a centered wordmark, workspace picker and mode selector.
**Detection & Basic Fix** uses deterministic phrase matching and runs the local
scanner on request. **Advanced AI Agent** shares the same workspace and local
commands. Provider execution is planned for a later phase. The setup screens do
not start a scan. The interface keeps the terminal's own background, uses a
readable light or dark palette, and falls back to ASCII when Unicode is unsafe.
A footer shows the workspace, the current Git branch when readable, and the
installed version.

Type **Scan my project** or **/scan**. Results appear inline with actual scanner
progress. Try **Show my backend dependencies**, **Inspect Docker configuration**,
**Which package manager am I using?**, or **Show my environment references**.
Follow-up requests use the last scan for the current workspace and show its timestamp.
Use **/scan** to refresh or **/workspace** to switch directories and invalidate the cache.

| Commands                                                       | Use                                                                                 |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `/scan`, `/project`, `/apps`, `/frameworks`                    | Refresh or inspect project intelligence                                             |
| `/dependencies [application]`, `/env`, `/docker`               | Inspect dependency versions, variable names and containers                          |
| `/infrastructure`, `/database`, `/runtime`                     | Inspect infrastructure, databases, runtimes and package managers                    |
| `/config [validate]`, `/workspace [path]`, `/mode [local\|ai]` | Inspect configuration or change session context                                     |
| `/status`, `/clear`, `/help`, `/exit`                          | Manage the session. Clear empties the conversation view and retains the scan cache. |

Press **Ctrl+P** or type **/** to search commands. Use **Tab** to complete a
command into the composer and **Enter** to submit. **Ctrl+J** or **Alt+Enter**
inserts a new line. Bracketed paste preserves pasted line breaks as a single draft.
**Up/Down** recalls submitted commands, **PgUp/PgDn** scrolls reports, and
**Ctrl+L** redraws the terminal. **Ctrl+T** changes mode. **Esc** closes overlays.
**Ctrl+C** cancels an active scan or exits when idle.

Sessions keep bounded history in memory. Reports display environment names and
omit assigned values. The local session does not execute project code or invoke
external services. Direct commands and JSON output remain available. CI,
redirected streams, and terminals reporting `TERM=dumb` use direct CLI behavior.
The terminal keeps its own background theme and honors `NO_COLOR`.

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

### Windows PowerShell UTF-8 JSON export

When redirecting JSON output to a file in Windows PowerShell 5.1, the default encoding may not be UTF-8. Use one of these methods:

**Method 1: Using `Out-File` with explicit UTF-8 encoding**

```powershell
deplix scan --json | Out-File -FilePath scan.json -Encoding utf8
```

**Method 2: Using System.IO.File with .NET**

```powershell
$output = deplix scan --json
[System.IO.File]::WriteAllText("scan.json", $output, [System.Text.Encoding]::UTF8)
```

**Method 3: Using PowerShell 7+ (Core) which defaults to UTF-8**

```powershell
pwsh -c "deplix scan --json | Out-File -FilePath scan.json -Encoding utf8"
```

Setting `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` alone does not guarantee UTF-8 file redirection in PowerShell 5.1.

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
├── agent/            Local intents, command registry, sessions, and report data
├── cli/              Direct commands, terminal workspace, prompts, and output
├── config/           Zod schemas and configuration loading
├── constants/        Shared product constants and version source
├── core/             Deplix SDK class and project metadata
├── errors/           Structured error types and safe error conversion
├── logging/          Configurable logger with injectable sink
├── scanner/          Workspace discovery, parsing, detectors, and intelligence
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
