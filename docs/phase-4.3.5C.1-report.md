# Phase 4.3.5C.1 Database Intelligence Closure

## Acceptance

Phase 4.3.5C remains open. Phase 4.3.5D is not ready for handoff. The closure adds source-backed client discovery, bounded endpoint parsing and explicit migration completion checks. Material static requirements remain, particularly provisioning contradictions, richer source and deployment correlation, and migration-to-database health analysis.

## Capability matrix

| Capability                  | Result and boundary                                                                                                                                                                                                                                                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client discovery            | Recognizes supported import or require bindings and client calls for Mongoose, MongoClient, pg, mysql2, Prisma, Sequelize, Redis, ioredis, Supabase and selected SQLite clients. Python token analysis recognizes common forms of psycopg, SQLAlchemy, PyMongo, Redis and sqlite3. A package alone produces no client relationship.                |
| Client configuration        | Reads literal strings, bounded same-file constant references, supported option objects and direct environment references. Client factories wrapped in application helpers, imported configuration, complex Python arguments and indirect environment access remain partial.                                                                        |
| Deployment association      | Associates supported literal startup commands with source files and uses the selected Compose model. Inline values take precedence over environment files, and the last eligible file wins. Quoted or complex file syntax, image-level defaults and standalone runtime environment values remain unresolved here.                                  |
| Endpoint evaluation         | Checks protocol compatibility and literal endpoint validity, including bracketed IPv6, percent-encoded components and up to eight PostgreSQL or MongoDB host entries. Mixed valid and invalid endpoints retain an incomplete assessment. A MongoDB SRV endpoint remains DNS-independent. Exact Compose service references can produce local edges. |
| SQLite and external clients | Recognizes literal SQLite configuration and incompatible network URI-shaped arguments. Recognizes literal Supabase HTTP endpoints. File existence under deployed storage, permissions and external service provisioning remain unresolved.                                                                                                         |
| Provisioning                | Protocol and literal port checks are supported. Required configuration, explicit database names and authentication contradictions are still open. Initialization variables alone are insufficient to establish persisted state, users or credentials.                                                                                              |
| Migration ordering          | Matches supported literal Prisma, Sequelize, Alembic and Django commands on explicitly required services. Flags a dependency condition that allows startup before the declared migration finishes. Migration-to-database health prerequisites and script indirection remain open.                                                                  |
| Runtime checks              | Connectivity, credentials, live health, migration execution and database state belong to Phase 7.                                                                                                                                                                                                                                                  |

The engine retains 41 rule IDs. Changes extend DB-003 and DB-004. DB-001 and DB-002 retain their prior behavior. Source analysis uses the existing TypeScript syntax cache, Python tokenizer, file boundary enforcement and relationship index. The 2 MiB supplemental budget, 512 KiB security reserve and 64 KiB per-file limit remain in force.

## Independent benchmark

The closure corpus retains the first frozen annotation and its checksum. Its first score exposed an annotation schema issue. Standalone fixtures omitted the required null service field, and bare Python scripts were assigned an application owner without a project declaration. Version 1.0.1 made those corrections without modifying the evaluator. Version 1.0.2 was separately frozen before evaluation. It corrects API invocation shapes for pg, Node Redis and Python Redis and adds a TypeScript alias fixture. These versions have separate hashes and the historical corpus locks were preserved.

The final corpus has 44 scenarios covering literal clients, dependency-only controls, bounded configuration indirection, malformed and mixed multi-host endpoints, SRV and IPv6, unresolved environment references, and explicit migration conditions. The integration suite separately exercises Compose environment precedence and literal host/port options. The benchmark omits broad provisioning, import-based indirection and migration health assertions, so its score only applies to the covered subset.

The final closure benchmark matched all 16 supported findings, with zero false positives or false negatives, 100% ownership agreement, zero healthy false alarms and both annotated incomplete outcomes matched. Neither encoded nor decoded credential canaries appeared in diagnostic output, and the scans made zero inspected file modifications. Normalized output matched across paired runs of all ten historical variants and both scored closure versions. All ten historical variants preserved their complete finding arrays, including the 54-scenario database corpus and its 34 findings. The historical gate retained both the exports capability transition and the React alias no-finding transition.

The original closure annotation was also rerun. Its score remains lower because the standalone ownership fields were malformed and several fixture calls used unsupported argument forms. That result is excluded from the score for the separately frozen final corpus.

## Real-workspace assessment

| Workspace        | Client relationships | Evidence                                                                                                    |
| ---------------- | -------------------: | ----------------------------------------------------------------------------------------------------------- |
| Deplix           |                    0 | No inspected production source established a supported client endpoint.                                     |
| ZipDrop root     |                    1 | Backend-owned Supabase initialization uses an environment reference. The endpoint assessment is incomplete. |
| ZipDrop frontend |                    0 | No inspected production source established a supported client endpoint.                                     |
| ZipDrop backend  |                    1 | The same Supabase relationship is owned by the root application when the backend is scanned directly.       |

The previous Compose-only rule skipped ZipDrop because it lacked applicable endpoint declarations. This phase records the inspected Supabase call and its environment provenance without attributing a local database or runtime connection. A separate source review located Mongoose connection syntax in the backend entry file, but that file exceeds the 64 KiB diagnostic read limit. The diagnostic run reports that evidence as incomplete. No database finding was emitted for an unknown deployment value.

## Performance

Five alternating fresh-process samples were taken per workspace and build. Results are milliseconds.

| Workspace | Phase 4.3.5C                 | Phase 4.3.5C.1               | Median before / after | Change |
| --------- | ---------------------------- | ---------------------------- | --------------------- | -----: |
| Deplix    | 2105, 2147, 2194, 2300, 2626 | 2595, 2427, 2793, 2236, 2847 | 2194 / 2595           | +18.3% |
| ZipDrop   | 4285, 4317, 3968, 3536, 3719 | 3396, 3395, 3323, 3825, 3391 | 3968 / 3395           | −14.4% |

Hash and Git status checks passed for the real-workspace comparison. Each scan reported zero inspected file writes. Human and structured results agreed, and unrelated finding IDs were preserved across all four workspace scopes.

Deplix's initial increase triggered a second five-pair run with alternating build order. The full scan medians were 2,426 and 2,507 ms (+3.3%). The DB-003-only medians were 1,354 and 1,370 ms (+1.2%). DB-003 skipped Deplix without supplemental reads in both builds. The initial increase did not reproduce in the second measurement.

## Packaged and Windows verification

The isolated tarball passed CLI version, SDK and strict TypeScript consumption checks. Its CLI identified a source protocol contradiction without exposing the endpoint. All 39 focused Windows path and junction tests passed. The packaged interactive agent passed diagnosis, follow-up, cancellation and recovery, workspace switching, resize and exit checks at 160×45 and 100×26.

## Tests and coverage

The final coverage run passed 1,624 tests across 62 files, with four skips. Global coverage reached 93.13% statements, 85.52% branches, 96.59% functions and 95.44% lines. The configured 80% gates and the separate 85% global branch target passed.

| Check                           | Result |
| ------------------------------- | ------ |
| `npm run typecheck`             | Passed |
| `npm run lint`                  | Passed |
| `npm run format:check`          | Passed |
| `npm run test`                  | Passed |
| `npm run test:coverage`         | Passed |
| `npm run check`                 | Passed |
| `npm run build`                 | Passed |
| `npm pack --dry-run`            | Passed |
| `npm run benchmark:diagnostics` | Passed |
