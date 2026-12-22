import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, pool } from "../db/client.js";
import { activities, activity_allocations, timeBlocks, users } from "../db/schema.js";
import { persistTimeBlockInTransaction } from "./timeBlockService.js";

async function runTransactionRollbackTests() {
  console.log("Running transaction commit & rollback integration tests...\n");

  const initialStart = new Date("2026-12-19T10:00:00.000Z");
  const testGoogleId = `tx-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const [testUser] = await db
    .insert(users)
    .values({
      googleId: testGoogleId,
      email: `${testGoogleId}@example.com`,
      name: "Transaction Test User",
      trackingStartedAt: initialStart,
    })
    .returning();

  const [testActivity] = await db
    .insert(activities)
    .values({
      userId: testUser.id,
      name: "Tx Test Activity",
      color: "#22d3ee",
    })
    .returning();

  try {
    // ── Test 1: Failing step 2 rolls back step 1 and prevents step 3 ──────────
    const failedEnd = new Date("2026-12-19T10:30:00.000Z");
    let threwError = false;

    try {
      // Step 1 (INSERT INTO time_blocks) succeeds inside the tx.
      // Step 2 (INSERT INTO activity_allocations) fails because percentage=150
      // violates CHECK ("percentage" >= 0 AND "percentage" <= 100) AND/OR a bad FK.
      await persistTimeBlockInTransaction(db, {
        userId: testUser.id,
        startTime: initialStart,
        endTime: failedEnd,
        note: "should-rollback",
        allocations: [
          { activityId: testActivity.id, percentage: 150 },
        ],
      });
    } catch (err) {
      threwError = true;
      console.log(
        "✓ Step 2 failed as expected inside transaction:",
        err instanceof Error ? err.message : String(err)
      );
    }

    assert.equal(threwError, true, "Transaction must throw when step 2 fails");

    const blocksAfterFailure = await db
      .select()
      .from(timeBlocks)
      .where(eq(timeBlocks.userId, testUser.id));
    assert.equal(
      blocksAfterFailure.length,
      0,
      "Atomicity check: step 1 time_blocks insert must be rolled back when step 2 fails"
    );

    const [userAfterFailure] = await db
      .select({ trackingStartedAt: users.trackingStartedAt })
      .from(users)
      .where(eq(users.id, testUser.id));
    assert.equal(
      userAfterFailure.trackingStartedAt?.toISOString(),
      initialStart.toISOString(),
      "Atomicity check: users.trackingStartedAt must remain unchanged after rollback"
    );
    console.log("✓ Test 1 passed: Step 1 rolled back and Step 3 did not execute when Step 2 failed\n");

    // ── Test 2: Valid multi-step write commits all 3 steps atomically ─────────
    const committedEnd = new Date("2026-12-19T11:00:00.000Z");
    const result = await persistTimeBlockInTransaction(db, {
      userId: testUser.id,
      startTime: initialStart,
      endTime: committedEnd,
      note: "committed-block",
      allocations: [{ activityId: testActivity.id, percentage: 100 }],
    });

    assert.ok(result.block.id > 0, "time_blocks row created");
    assert.equal(result.insertedAllocations.length, 1, "activity_allocations row created");

    const blocksAfterCommit = await db
      .select()
      .from(timeBlocks)
      .where(eq(timeBlocks.userId, testUser.id));
    assert.equal(blocksAfterCommit.length, 1, "Committed block persisted");

    const allocsAfterCommit = await db
      .select()
      .from(activity_allocations)
      .where(eq(activity_allocations.timeBlockId, result.block.id));
    assert.equal(allocsAfterCommit.length, 1, "Committed allocation persisted");

    const [userAfterCommit] = await db
      .select({ trackingStartedAt: users.trackingStartedAt })
      .from(users)
      .where(eq(users.id, testUser.id));
    assert.equal(
      userAfterCommit.trackingStartedAt?.toISOString(),
      committedEnd.toISOString(),
      "users.trackingStartedAt advanced atomically on commit"
    );
    console.log("✓ Test 2 passed: Valid multi-step write committed all 3 steps atomically\n");
  } finally {
    // Clean up temporary fixture rows (cascades to activities, time_blocks, activity_allocations)
    await db.delete(users).where(eq(users.id, testUser.id));
    await pool.end();
  }
}

runTransactionRollbackTests().catch((err) => {
  console.error("Transaction rollback test failed:", err);
  process.exit(1);
});
