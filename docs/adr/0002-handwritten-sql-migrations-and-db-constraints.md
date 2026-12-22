# ADR 0002: Hand-Written SQL Migrations for DB Integrity Constraints

## Context
Chronolog uses Drizzle ORM (`apps/api/src/db/schema.ts`) and `drizzle-kit generate` / `migrate` for schema evolution, while also having a destructive local reset script (`apps/api/src/db/push.ts`). To enforce PostgreSQL-level invariants (`end_time >= start_time` on `time_blocks`, `percentage BETWEEN 0 AND 100` on `activity_allocations`) and demonstrate plain SQL migrations outside the ORM, we needed a repeatable way to apply hand-written `.sql` files safely without resetting data.

## Decision
1. Store hand-written plain SQL migrations under `apps/api/sql/`.
2. Apply them inside an explicit PostgreSQL transaction (`BEGIN` / `COMMIT` / `ROLLBACK`) via `apps/api/src/db/applyManualMigration.ts` (`npm run db:migrate:manual`), tracking executed filenames in `manual_sql_migrations`.
3. Mirror any new columns (`time_blocks.note`) in `apps/api/src/db/schema.ts` so TypeScript types stay aligned with the database.

## Alternatives Considered
- Running `drizzle-kit push` directly against `DATABASE_URL`: skipped because it bypasses reviewable `.sql` history and is unsafe for shared/production databases.
- Relying only on application-layer validation in `POST /log-session`: skipped because direct DB writes or future endpoints could still insert invalid rows without DB `CHECK` constraints.

## Consequences
- Positive: Plain SQL constraints are reviewable, idempotent, and enforced by PostgreSQL regardless of caller.
- Negative: Teams must keep `apps/api/src/db/schema.ts` manually aligned with any columns added via `apps/api/sql/`, and future Drizzle snapshot diffs should account for them.
