import type { ConvexReactClient } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { withAuditOperation } from "@/lib/audit-operation";
import { chunk } from "@/lib/chunk";

export const BULK_ACTION_BATCH_SIZE = 100;

export type BatchedRunResult<TId> = {
  completedIds: TId[];
  remainingIds: TId[];
};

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
