# Deployment diagnostics

Use `scan` for project discovery and `diagnose` for deployment findings.
Diagnostics inspect workspace files and report recommendations. Repair is planned for a separate phase.

```powershell
deplix diagnose
deplix diagnose --workspace "D:\Projects\ZipDrop" --json
deplix diagnose --category docker
deplix diagnose --app backend --severity error
deplix diagnose --rule ENV-001
deplix diagnose --scope all
deplix rules --json
```

The workspace defaults to the selected project. An application selector matches
one discovered application by ID, name, or relative path. Category and severity
are exact lowercase values, and rule IDs are case-insensitive. Selectors combine
with AND semantics. Rules can be listed by category with `rules --category docker`.

Production scope is the default. It excludes observations from recognized tests,
fixtures, examples, documentation, generated output, and development tooling
configuration. A literal Compose build reference can bring an example or fixture
into deployment scope. Key-shaped material can still appear as a potential
security finding in test or example scope, with the content withheld. Use
`--scope all`, SDK `scope: "all"`, or `/diagnose --scope all` to include these
scopes. Root `.gitignore`, `.deplixignore`, and configured scanner exclusions
apply in both modes. Select a fixture as the workspace to diagnose it directly.
Unknown scope remains eligible for inspection.

A returned report uses exit code 0. Consumers should check `data.status` for
`complete`, `partial`, `cancelled`, or `failed` and inspect the findings for
their severity policy. Invocation errors use existing CLI exit codes. JSON
uses the normal versioned CLI envelope. The report includes its own schema
version, execution status, findings, rule outcomes, statistics, and limitations.

In the terminal agent, try “Diagnose my project”, “Check Docker configuration”,
or “Explain the first issue”. Commands include `/diagnose docker`,
`/diagnose --app backend`, `/issues --severity error`, `/critical`,
`/warnings`, `/explain <finding-id>`, `/recommend <finding-id>`, and
`/rules docker`. Follow-ups use the latest diagnostic report for that workspace
and inherit the set of findings collected by that run.
`/diagnostic-status` and “Which checks could not run?” explain incomplete checks.

Phase 4.3 adds these bounded application checks.

| Rule      | Supported evidence                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| DEP-005   | Literal runtime imports and the nearest npm manifest, including scoped names and package subpaths              |
| DEP-006   | Explicit relative `.mjs` imports from native ESM modules                                                       |
| DEP-007   | Name-based `workspace:*`, `workspace:^`, or `workspace:~` and root manifest workspace globs                    |
| ENV-003   | Literal Node Compose entry command, copied source, a simple missing-value guard, and a similar environment key |
| RUN-004   | Multi-stage Node Dockerfile, adjacent manifest, and supported literal Compose targets                          |
| RUN-005   | Literal final Python image whose major/minor is below a simple `requires-python` minimum                       |
| BUILD-002 | Plain `tsc` build, explicit `outDir`, and a literal Node startup path outside that output                      |

These rules report potential issues. Import analysis uses the TypeScript syntax
parser for static imports, re-exports, top-level literal dynamic import
initializers, and top-level CommonJS initializers in `.cjs` files. It excludes
type-only imports, builtins, package import-map specifiers, and common custom
resolution configurations. It does not execute TypeScript configuration or
load inspected packages. Missing relative-target checks are restricted to
literal native ESM module extensions. General exports resolution and arbitrary
Docker artifact flow remain unsupported.

Phase 4.3.1 expands DEP-006 to explicit relative `.js` and `.cjs` targets
from native `.mjs` modules. DEP-007 reads simple root pnpm YAML patterns,
including exclusions, and root manifest workspace arrays or package lists.
Workspace protocol aliases and custom package exports resolution remain open.

RUN-005 and RUN-006 handle stable numeric Python release constraints from
`project.requires-python`. Supported operators include exact matches,
ordered bounds, compatible releases, wildcard equality, and exclusions.
RUN-006 checks quoted literal GitHub Actions setup-python selections and
simple matrices when the job runs a supported root Python command. Dynamic
and conditional CI, unquoted version numbers, and prerelease constraints
remain out of scope. DOCK-005 checks literal targets against named stages in
a parsed local Dockerfile. It skips dynamic and unparsed stage declarations.

An evaluated outcome can include `observationCount` before root-cause
grouping. Incomplete evaluations retain their existing unavailable status
and can include `partial: true` with their observation count.

## Public SDK

```typescript
import { Deplix, type DiagnosticReport } from "deplix";

const cancellation = new AbortController();
const report: DiagnosticReport = await new Deplix().diagnose({
  workspace: process.cwd(),
  category: "docker",
  signal: cancellation.signal,
  progress: ({ phase, completed, total }) => {
    process.stderr.write(`${phase} ${completed}/${total}\n`);
  },
});
```

The SDK is silent by default. It accepts workspace, application, category,
rule, excluded rules, and severity selectors. Errors validating inputs are
reported as exceptions. The catalog is also available as `listDiagnosticRules()`.

## Rule lifecycle and evidence

The diagnostic context reuses the scanner inventory, parsed metadata, and
application ownership. Additional source reads are bounded and checked against
the selected workspace. Rules run in stable ID order and report evaluated,
skipped, unavailable, or failed outcomes. Findings are deduplicated with stable
IDs derived from rule and location evidence. Docker, CI, and platform commands that
name the same missing npm script in the same manifest produce one finding with
source evidence from both contexts. The optional SDK and JSON `correlation`
field includes the shared ID, reason, confidence, and source rule IDs.
Independent findings stay separate even when they share a file. Cancelled
reports identify rules that did not complete.
Docker and CI runtime contradictions can also group when they share the same
manifest engine requirement. Grouped evidence retains its original locations.
`scope` classifies the finding's source and evidence `kind` identifies the
direct observation or correlated location. Some rules expose `expected` and
`verification` fields for static verification.

Each rule has exactly one outcome. Registered rules equal selected plus
filter-excluded rules. Skipped rules consist of filter exclusions,
not-applicable checks, and scope exclusions. Applicable counts represent the
remaining work, including selected rules interrupted before applicability
could be determined. Unavailable checks can still contribute findings when
part of their evidence was usable. The report distinguishes step outcomes
from the overall result and lists reasons for unavailable checks.

Confirmed means supported directly by static evidence and currently uses
confidence 0.95. Potential means important context may exist outside inspected
files and currently uses confidence 0.65. Severity is independent of confidence.
Errors represent definite static inconsistencies. Warnings require deployment
context or review. Critical and informational severities are reserved for higher
impact and informational observations.

| Rule       | Severity | Applies to                                                                      |
| ---------- | -------- | ------------------------------------------------------------------------------- |
| APP-001    | Error    | Parsed npm manifest with invalid structural types                               |
| BUILD-001  | Error    | Missing literal TypeScript project reference                                    |
| CI-001     | Warning  | Missing npm script referenced by a literal GitHub Actions step                  |
| DB-001     | Error    | Invalid literal Compose readiness port for recognized database or cache tooling |
| DEP-001    | Warning  | Multiple supported lockfiles alongside an npm manifest                          |
| DEP-002    | Error    | Empty or non-string declaration in an npm dependency section                    |
| DEPLOY-001 | Warning  | Missing npm script in a supported Vercel, Railway, Netlify, or Render command   |
| DOCK-001   | Error    | Missing literal local Compose build context                                     |
| DOCK-002   | Warning  | Compose dependency absent from the inspected file                               |
| ENV-001    | Warning  | Source reference absent from inspected environment declarations                 |
| NET-001    | Error    | Invalid literal Compose mapping port                                            |
| PROXY-001  | Error    | Invalid literal Nginx or Caddy upstream port                                    |
| RUN-001    | Error    | Conflicting exact Node.js manifest and version-file pins                        |
| SEC-001    | Warning  | Sensitive-looking public-prefixed environment name                              |
| SEC-002    | Warning  | Private key header marker in inspected source                                   |

| Rule     | Severity | Phase 4.1 applicability and required evidence                                                                         |
| -------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| DB-002   | Warning  | Literal database URL in an explicitly loaded Compose environment file uses the database service's published host port |
| DEP-003  | Warning  | Dependency specification differs from the adjacent npm v2/v3 lockfile root entry                                      |
| DOCK-003 | Warning  | Literal Docker npm startup script absent from the adjacent manifest copied into its working directory                 |
| RUN-002  | Error    | Single-stage Docker Node.js version incompatible with the adjacent manifest engine range                              |
| RUN-003  | Warning  | Root npm job uses an incompatible GitHub Actions setup-node version or simple matrix entry                            |
| SEC-003  | Warning  | Explicit privileged Compose service or recognized Docker socket bind mount                                            |

| Rule       | Severity | Phase 4.2 applicability and required evidence                                                         |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------- |
| APP-002    | Warning  | Literal npm start command names a missing source entry without a recognized build lifecycle           |
| DEP-004    | Error    | Literal in-workspace npm file dependency points to a missing path                                     |
| DEPLOY-002 | Warning  | Explicit Render or Netlify base directory is missing locally                                          |
| DOCK-004   | Error    | Explicit Dockerfile path is missing from a known local Compose build context                          |
| ENV-002    | Error    | Required literal Compose environment file is missing                                                  |
| PROXY-002  | Warning  | Mounted Nginx or Caddy configuration uses a service's published host port on a shared Compose network |

Runtime comparison uses npm semver for exact, wildcard, compound, alternative,
caret, tilde and prerelease constraints. It reports a numeric tag or version
prefix when its supported versions and the declared requirement are disjoint.
Mixed Docker stages and customized or conditional CI matrices remain outside
this comparison.

Findings contain fixed descriptions and remediation text, a relative path, and
a line number where available. Private key and environment values are withheld.
The engine does not execute project code, contact services, or modify project files.
Dynamic commands, unsupported Compose merge syntax, live health, service availability,
remote state, and general dependency or runtime compatibility remain outside the
implemented checks.

## Infrastructure security

| Rule    | Static evidence                                                                                                                                       |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-001 | Sensitive public environment reference or credential-shaped literal in a recognized client-build configuration.                                       |
| SEC-002 | Private-key markers, credential-shaped Docker or Compose literals, retained build arguments, and explicit final-stage secret-file copies.             |
| SEC-003 | Explicit privileged mode, Docker socket access, sensitive host binds, capabilities, disabled confinement, host namespaces and selected device grants. |
| SEC-004 | Explicit root identity in a selected Docker stage or effective Compose user override.                                                                 |
| SEC-005 | Explicit unrestricted sensitive port bindings and supported disabled database authentication or protection settings.                                  |
| SEC-006 | Scoped Nginx TLS verification, obsolete protocol declarations, access-policy contradictions and sensitive direct upstream routing.                    |

The security rules report potential deployment risks. Implicit host bind defaults, external image user settings, arbitrary proxy includes and persisted database authentication require additional evidence. The rules keep credential values out of their observations and verify only inspected configuration.

## Application lifecycle

| Rule      | Static evidence                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------- |
| APP-003   | Literal Python startup module, callable or recognizable server-interface contradiction.                          |
| BUILD-003 | CLI/compiler artifact or framework output differs from an explicitly selected startup or publish contract.       |
| CI-002    | Literal Actions working directory or named artifact disagrees with an explicit workflow contract.                |
| DEP-008   | Explicit package manager, immutable installation or production-only installation contradicts the selected build. |
| DEP-009   | Required local Python requirements include is missing or a supported dependency declaration is malformed.        |
| RUN-007   | A project-relative executable or Python worker selected by a supported subprocess call is absent.                |

Generated outputs are assessed using declared build settings. Local scans preserve uncertainty around external deployment settings, dynamically selected startup and build commands, and executables supplied on the runtime search path.

### Lifecycle closure checks

BUILD-003 also supports bounded tsup named entry maps, literal format lists and shared configuration objects. DEP-008 checks explicit Corepack version selection. DEP-009 can compare four recognized Python import families against a literal no-dependencies requirements installation. CI-002 can compare an explicit artifact upload with a recognized build output directory. RUN-007 records recognized native executable declarations in a Dockerfile's final stage while preserving uncertainty about runtime availability.
