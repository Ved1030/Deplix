# Deplix.ai

**Detect. Diagnose. Fix. Deploy.**

Deplix.ai is a local-first deployment intelligence agent for developers. It helps
teams find, understand and repair deployment problems across frontend
applications, backend services, databases, networking, containers, servers and
infrastructure.

> Status: early foundation build (`0.1.0`). Deplix is not published to npm yet.
> The diagnostic engine, repair engine, AI providers and full interactive CLI are
> not implemented in this phase.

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

Phase 1 implements the core foundation only:

- Strict TypeScript ESM package with a public SDK and CLI entry point.
- Validated, layered configuration with safe defaults.
- Centralized error handling and secret redaction utilities.
- A structured logger that is silent by default for SDK consumers.
- Cross-platform filesystem and project-boundary utilities.
- Foundational permission contracts that deny all privileged operations by
  default.
- Minimal CLI support for `deplix`, `deplix --help` and `deplix --version`.
- Unit and integration tests for all implemented modules.

The following are explicitly not implemented yet:

- Diagnostic rules and the scanning engine.
- Automatic or AI-assisted repairs.
- Framework, database, container or infrastructure detection.
- AI providers, prompts and the AI agent.
- Dashboard and MCP server.
- Full interactive CLI workflows.

## Technology stack

- Node.js 22.13 or later
- TypeScript with strict type checking
- ESM modules
- Commander.js for the CLI
- Zod for runtime configuration validation
- Chalk for optional terminal colors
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
├── cli/          Minimal CLI entry point
├── config/       Zod schemas and configuration loading
├── constants/    Shared product constants and version source
├── core/         Deplix SDK class and project metadata
├── errors/       Structured error types and safe error conversion
├── logging/      Configurable logger with injectable sink
├── security/     Secret redaction and foundational permissions
├── types/        Public configuration, diagnostic and repair contracts
└── utils/        Cross-platform filesystem and path utilities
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
