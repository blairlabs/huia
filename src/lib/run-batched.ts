import { chunk } from "@/lib/chunk";

export const BULK_ACTION_BATCH_SIZE = 100;

export type BatchedRunResult<TId> = {
  completedIds: TId[];
  remainingIds: TId[];
};

export async function runBatched<TId, TResult>(
  ids: readonly TId[],
  batchSize: number,
  runBatch: (batch: TId[], auditBatchId: string) => Promise<TResult>,
): Promise<BatchedRunResult<TId>> {
  const auditBatchId = crypto.randomUUID();
  const completedIds: TId[] = [];

  for (const batch of chunk(ids, batchSize)) {
    try {
      await runBatch(batch, auditBatchId);
    } catch (error) {
      if (completedIds.length === 0) throw error;

      return { completedIds, remainingIds: ids.slice(completedIds.length) };
    }

    completedIds.push(...batch);
  }

  return { completedIds, remainingIds: [] };
}
