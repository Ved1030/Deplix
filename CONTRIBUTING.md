# Contributing to Deplix.ai

Thank you for helping improve Deplix.ai. This project follows a local-first,
secure-by-default approach and values small, reviewable changes.

## Development setup

Requirements:

- Node.js 22.13 or later
- npm 10 or later

```bash
npm install
npm run check
```

Use `npx tsx src/cli/index.ts --help` to run the CLI from TypeScript sources.

## Coding standards

- Use TypeScript in strict mode and ESM imports with explicit `.js` extensions.
- Keep modules focused and avoid unnecessary abstractions.
- Prefer Node.js built-in modules over new dependencies.
- Do not add a dependency unless it is genuinely required.
- Never log, persist or transmit secrets, credentials or environment values.
- Use the centralized logger in core modules instead of `console`.
- Return structured Deplix errors for expected failure modes.
- Keep all privileged operations denied by default.
- Do not implement future-phase features behind fake or simulated results.

Formatting and linting are enforced with Prettier and ESLint:

```bash
npm run format
npm run lint:fix
```

Do not disable lint rules globally to hide a problem.

## Testing requirements

- Add or update tests for every behavioral change.
- Use temporary directories and controlled fixtures. Do not modify real developer
  projects.
- Phase 1 tests must not require network access or paid APIs.
- Avoid trivial tests that only increase coverage.
- Do not mock away the behavior a test is meant to verify.

Run the full quality gate before opening a pull request:

```bash
npm run check
npm run test:coverage
npm run build
```

## Contribution workflow

1. Create a focused branch for your change.
2. Make the smallest coherent change that solves the problem.
3. Add or update documentation when behavior or public APIs change.
4. Run the quality gate and resolve genuine failures.
5. Describe the change, its motivation and any limitations in the pull request.

Do not commit generated build output, coverage reports, local environment files or
secrets. Do not publish packages or push tags without explicit maintainer
approval.

## Scope and design review

Large features, new dependencies, public API changes and any feature that can
modify user files or execute commands should be discussed with maintainers before
implementation. Later phases must preserve the safe defaults and approval model
established in Phase 1.

## License

By contributing, you agree that your contributions are licensed under the MIT
License used by this project.
