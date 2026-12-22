# Transactions, ACID, ORM Trade-offs, and Split Architecture

This document explains how multi-step writes stay consistent in PostgreSQL, the trade-offs of our ORMs (Drizzle in Chronolog, Prisma in KhaataLedger), the difference between Drizzle `generate` and `push`, the hand-written SQL migration applied in this PR, and why the frontend and Node API are deployed separately.

---

## 1. What a Transaction Is & All Four ACID Properties

A database transaction is **not** a single query. It is a logical unit of work that groups multiple reads and writes between `BEGIN` and `COMMIT` so PostgreSQL treats them as one indivisible operation: either every step succeeds permanently, or none of them take effect.

### Real Multi-Step Write in Chronolog (`POST /log-session`)

Extracted into `apps/api/src/services/timeBlockService.ts` (`persistTimeBlockInTransaction`) and called by `POST /log-session` in `apps/api/src/server.ts`:

1. Inserts a new row into `time_blocks` (`userId`, `startTime`, `endTime`, optional `note`).
2. Inserts one or more rows into `activity_allocations` referencing `time_blocks.id`.
3. Updates `users.tracking_started_at` to `endTime` so the next contiguous block starts cleanly.

```ts
export async function persistTimeBlockInTransaction(
  db: typeof dbClient,
  input: PersistTimeBlockInput
) {
  return db.transaction(async (tx) => {
    const [block] = await tx
      .insert(timeBlocks)
      .values({
        userId: input.userId,
        startTime: input.startTime,
        endTime: input.endTime,
        ...(input.note !== undefined ? { note: input.note } : {}),
      })
      .returning();

    const insertedAllocations = await tx
      .insert(activity_allocations)
      .values(
        input.allocations.map((a) => ({
          timeBlockId: block.id,
          activityId: a.activityId,
          percentage: a.percentage,
        }))
      )
      .returning();

    await tx
      .update(users)
      .set({ trackingStartedAt: input.endTime })
      .where(eq(users.id, input.userId));

    return { block, insertedAllocations };
  });
}
```

### Related Multi-Step Write in KhaataLedger (`createSale`)

In `KhaataLedger/server/src/controllers/sale.controller.ts`, `prisma.$transaction(async (tx) => ...)` wraps:

- Creating the `Sale` header (`totalAmount` revenue) and `SaleLineItem` rows.
- Conditionally decrementing `InventoryItem.currentStock` with `currentStock: { gte: item.quantity }` (throwing HTTP 409 if stock changed concurrently).
- For `CREDIT` sales, finding/creating a `Khata`, inserting a `CREDIT` `KhataEntry`, and incrementing `Customer.outstandingBalance`.
- Writing an `AuditLog` record.

### ACID Properties Applied

- **Atomicity (all-or-nothing):** If inserting `activity_allocations` fails in step 2, PostgreSQL rolls back the `time_blocks` row from step 1 and never advances `users.tracking_started_at`. There are no half-logged blocks.
- **Consistency (valid state to valid state):** Foreign keys (`time_block_id`, `activity_id`), `NOT NULL` columns, and the new DB-level `CHECK` constraints (`end_time >= start_time` and `percentage BETWEEN 0 AND 100`) are enforced on every commit. Any violation aborts the transaction.
- **Isolation (concurrent transactions do not corrupt each other):** Isolation is about *concurrency*, not "rows being separate." Under PostgreSQL's default `READ COMMITTED`, another concurrent request cannot read uncommitted rows created mid-transaction. In KhaataLedger's `createSale`, the conditional stock decrement acquires a row lock so two simultaneous sales cannot both read the same stock count and oversell.
- **Durability (persists after commit):** Once `COMMIT` returns, PostgreSQL has flushed the changes to its Write-Ahead Log (WAL) on disk, so a server crash or restart right after commit does not lose the data.

### Rollback Verification Output

Verified by running `npm --prefix apps/api run test:tx-rollback` (`apps/api/src/services/timeBlockService.test.ts`) against PostgreSQL:

- **Test 1 (Rollback):** Step 1 inserts into `time_blocks`, step 2 inserts `percentage = 150` which violates `activity_allocations_percentage_range_check`. The transaction throws, step 1's `time_blocks` row is rolled back (count = `0`), and `users.tracking_started_at` stays unchanged.
- **Test 2 (Commit):** A valid 3-step write (`percentage = 100`) commits `time_blocks`, `activity_allocations`, and updates `users.tracking_started_at` together. Temporary fixture rows are deleted in `finally`.

```text
Applying manual SQL migration: 0001_time_block_integrity_and_note.sql...
✓ Applied 0001_time_block_integrity_and_note.sql
Verified constraints in PostgreSQL: [
  {
    conname: 'activity_allocations_percentage_range_check',
    table_name: 'activity_allocations'
  },
  {
    conname: 'time_blocks_chronological_check',
    table_name: 'time_blocks'
  }
]

Running transaction commit & rollback integration tests...

✓ Step 2 failed as expected inside transaction: Failed query: insert into "activity_allocations" ("id", "time_block_id", "activity_id", "percentage") values (default, $1, $2, $3) returning "id", "time_block_id", "activity_id", "percentage"
params: 5,2,150
✓ Test 1 passed: Step 1 rolled back and Step 3 did not execute when Step 2 failed

✓ Test 2 passed: Valid multi-step write committed all 3 steps atomically
```

---

## 2. Hand-Written Plain SQL Migration

Instead of generating SQL through Drizzle Kit, this PR adds a plain SQL migration at `apps/api/sql/0001_time_block_integrity_and_note.sql` and a minimal `pg` runner at `apps/api/src/db/applyManualMigration.ts` (`npm --prefix apps/api run db:migrate:manual`).

What it does:

1. Creates `manual_sql_migrations` to record applied filenames idempotently.
2. Adds nullable `note text` column on `time_blocks` (mirrored in `apps/api/src/db/schema.ts`).
3. Adds `time_blocks_chronological_check` (`CHECK ("end_time" >= "start_time")`).
4. Adds `activity_allocations_percentage_range_check` (`CHECK ("percentage" >= 0 AND "percentage" <= 100)`).

Each `.sql` file runs inside an explicit `BEGIN` / `COMMIT` / `ROLLBACK` block using `pg`.

---

## 3. ORM Trade-offs: Drizzle & Prisma

### Drizzle ORM (Chronolog — `apps/api`)
- **Reason:** SQL-like TypeScript queries with zero code generation step and no heavy native query-engine binary, keeping deployments small and cold starts fast on Render.
- **Cost:** More manual boilerplate for shaping nested API responses (such as assembling `createdBlock` in `apps/api/src/server.ts`), and fewer automatic guardrails—running raw SQL outside `drizzle-kit` can cause `apps/api/drizzle/meta/` snapshots to drift if you are not careful.

### Prisma ORM (KhaataLedger — `server`)
- **Reason:** Fast schema modeling in `schema.prisma`, strongly typed generated client, clean nested `include` queries, and built-in `prisma migrate dev/deploy`.
- **Cost:** Bundles a native query-engine binary (larger footprint and slower Render cold starts), requires regenerating the client (`prisma generate`) after schema changes, and abstracts away exact SQL—making N+1 tuning or PostgreSQL-specific SQL features require `$queryRaw`.

### Drizzle Kit: `generate` vs `push`
- **`drizzle-kit generate` (`npm run db:generate`):** Diffs `apps/api/src/db/schema.ts` against the latest snapshot in `apps/api/drizzle/meta/` and writes a versioned `.sql` migration file without touching the database. Safe for PR review and repeatable deployment with `drizzle-kit migrate`.
- **`drizzle-kit push`:** Connects directly to `DATABASE_URL` and alters live tables immediately with no `.sql` migration history. Useful only for rapid local prototyping—risky in shared/production databases because destructive drops are not reviewed or tracked. *(Note: Chronolog's custom `npm run db:push` script in `apps/api/src/db/push.ts` drops and recreates tables destructively for local resets.)*

---

## 4. Splitting Next.js Frontend & Separate Node/Express API

Seen in KhaataLedger (`client/` Next.js 15 on Vercel + `server/` Express/Prisma on Render), and similarly in Chronolog (`apps/web` on Vercel + `apps/api` Express on Render):

- **Reason:** A dedicated long-running Node/Express server holds persistent PostgreSQL connection pools (avoiding serverless connection exhaustion), cleanly serves multiple clients (web + mobile), and in Chronolog hosts stateful WebSocket connections (`/ws`).
- **Cost:** Two separate deployments, cross-origin cookie/CORS setup (`credentials: true`, `SameSite=None`, and third-party cookie blocking in strict browsers), an extra network hop (`Browser -> Vercel -> Render -> Neon`), free-tier cold-start delays on Render, and duplicated TypeScript/validation contracts across frontend and backend.
