import type { ConvexReactClient } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { withAuditOperation } from "@/lib/audit-operation";
import { chunk } from "@/lib/chunk";

/** Default number of IDs processed per bulk action batch. */
export const BULK_ACTION_BATCH_SIZE = 100;

/** Outcome of a batched operation, listing IDs processed before completion or partial failure and any remaining IDs. */
export type BatchedRunResult<TId> = {
  completedIds: TId[];
  remainingIds: TId[];
};

/** Executes `runBatch` sequentially in chunks of `batchSize` inside an audit operation, rethrowing if the first batch fails and returning partial progress if a later batch fails. */
export async function runBatched<TId, TResult>(
  convex: ConvexReactClient,
  ids: readonly TId[],
  batchSize: number,
  runBatch: (batch: TId[], auditBatchId: Id<"auditLogOperations">) => Promise<TResult>,
): Promise<BatchedRunResult<TId>> {
  const batches = chunk(ids, batchSize);

  if (batches.length === 0) return { completedIds: [], remainingIds: [] };

  return await withAuditOperation(
    convex,
    async (auditBatchId) => {
      const completedIds: TId[] = [];

      for (const batch of batches) {
        try {
          await runBatch(batch, auditBatchId);
        } catch (error) {
          if (completedIds.length === 0) throw error;

          return { completedIds, remainingIds: ids.slice(completedIds.length) };
        }

        completedIds.push(...batch);
      }

      return { completedIds, remainingIds: [] };
    },
    batches.length,
  );
}
