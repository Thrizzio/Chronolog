import { eq } from "drizzle-orm";
import type { db as dbClient } from "../db/client.js";
import { activity_allocations, timeBlocks, users } from "../db/schema.js";

export interface AllocationInput {
  activityId: number;
  percentage: number;
}

export interface PersistTimeBlockInput {
  userId: number;
  startTime: Date;
  endTime: Date;
  allocations: AllocationInput[];
  note?: string | null;
}

/**
 * Persists a logged time block, its activity allocations, and advances the
 * user's trackingStartedAt pointer atomically inside a single PostgreSQL transaction.
 */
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
