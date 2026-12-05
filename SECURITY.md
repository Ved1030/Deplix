# Security Policy

Deplix.ai is designed to be local-first and secure by default. This document
describes the current security principles in Phase 1 and how to report a
vulnerability.

## Security principles

- **Local-first:** core analysis will run locally and requires no mandatory cloud
  service or network connection.
- **Deny by default:** automatic file modification, arbitrary command execution,
  outbound network access and AI data transmission are disabled by default.
- **Explicit approval:** future features that modify files, execute commands or
  transmit data must require explicit user permission.
- **No automatic telemetry:** Deplix does not include telemetry or remote logging.
- **No secrets in configuration:** project configuration may reference the name of
  an environment variable that holds an API key, but never the key value itself.
- **Project boundaries:** path utilities resolve symlinks and junctions and reject
  paths outside the project root.
- **Safe errors:** errors use machine-readable codes and human-readable messages
  that are passed through secret redaction before display.
- **No arbitrary code from configuration:** configuration is JSON only and is
  never executed as JavaScript.

## Diagnostic evidence

Diagnostics inspect local workspace data without executing project code or
loading project variables into the process environment. Supplemental reads
validate paths and enforce file and workspace budgets. Evidence excludes
private key content, inspected environment values, and connection strings.
Credential-like key material may be flagged in test or example files even in
production scope.

## Secret handling guidelines

- Keep API keys and credentials in environment variables or a local secret store.
- Never commit `.env` files, credentials, tokens or private keys.
- `.env.example` must contain only placeholder names or comments, never real
  values.
- Do not include secrets in issue reports, logs or pull requests.
- Assume that pattern-based redaction is incomplete. Redaction recognizes common
  patterns such as authorization headers, bearer tokens, named API keys,
  passwords, access tokens, recognizable provider key formats and credentials in
  connection URLs. It cannot guarantee detection of every possible secret.
- Avoid printing raw configuration objects, environment values, request headers
  or complete error payloads from external services.

## Current limitations

Phase 1 provides foundational security utilities only. The complete permission
manager, advanced sandboxing and full secret detection system are planned for
later phases. Do not rely on the current patterns as a complete data loss
prevention mechanism.

## Reporting a vulnerability

Please report security vulnerabilities privately. Use the private vulnerability
reporting or security advisory feature provided by the repository hosting
platform for this project. If that is unavailable, contact the project
maintainers through their established project communication channel.

Do not open a public issue containing exploit details, credentials, personal data
or sensitive logs.

Include where possible:

- A description of the issue and its impact.
- Steps to reproduce or a minimal proof of concept.
- Affected versions and platforms.
- Any suggested remediation.

Maintainers will acknowledge the report, investigate and coordinate a fix and
disclosure. No security contact email is published yet; this document will be
updated if a dedicated channel is established.
