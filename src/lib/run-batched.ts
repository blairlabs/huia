import { chunk } from "@/lib/chunk";

/** Batch size shared by every dashboard bulk action. */
export const BULK_ACTION_BATCH_SIZE = 100;

export type BatchedRunResult<TId> = {
  /** Ids whose batch finished. Always a prefix of the input ids. */
  completedIds: TId[];
  /** Ids from the failed batch onward, still in their original order. */
  remainingIds: TId[];
};

/**
 * Runs `runBatch` over consecutive batches of ids and stops at the first
 * failure. Returns what completed and what remains, so callers can keep the
 * failed rows selected. Throws when the first batch fails, because nothing
 * changed and the caller should show the underlying error.
 */
export async function runBatched<TId, TResult>(
  ids: readonly TId[],
  batchSize: number,
  runBatch: (batch: TId[]) => Promise<TResult>,
): Promise<BatchedRunResult<TId>> {
  const completedIds: TId[] = [];

  for (const batch of chunk(ids, batchSize)) {
    try {
      await runBatch(batch);
    } catch (error) {
      if (completedIds.length === 0) throw error;

      return { completedIds, remainingIds: ids.slice(completedIds.length) };
    }

    completedIds.push(...batch);
  }

  return { completedIds, remainingIds: [] };
}
