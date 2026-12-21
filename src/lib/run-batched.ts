import { Data, Effect, Match, Result } from "effect";
import type { ConvexReactClient } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { withAuditOperation } from "@/lib/audit-operation";
import type { AuditOperationRefused } from "@/lib/audit-operation";
import { chunk } from "@/lib/chunk";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { getUserErrorMessage } from "@/lib/errors";
import { casesHandled } from "@/shared/defects";

/** Default number of IDs processed per bulk action batch. */
export const BULK_ACTION_BATCH_SIZE = 100;

/** IDs processed by a batched operation that ran every batch, so `remainingIds` is empty. */
export type BatchedRunResult<TId> = {
  completedIds: TId[];
  remainingIds: TId[];
};

/** Progress of a batched run; `failureReason` is the user-facing reason the run stopped early, absent when every batch completed. */
export type BatchedRunProgress<TId> = BatchedRunResult<TId> & { failureReason?: string };

/** Expected failure when a batch rejects: `NoBatchCompleted` when the first batch failed, `PartiallyCompleted` when earlier batches succeeded. */
export class BatchedRunError<TId> extends Data.TaggedError("BatchedRunError")<{
  readonly operation: "runBatched";
  readonly reason: "NoBatchCompleted" | "PartiallyCompleted";
  readonly batchIndex: number;
  readonly completedIds: TId[];
  readonly remainingIds: TId[];
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Expected failure of `runBatched`: Convex refused to open its audit operation, or a batch rejected. */
export type BatchedRunFailure<TId> = AuditOperationRefused | BatchedRunError<TId>;

/**
 * Runs `runBatch` over `batches` in order under `auditBatchId`, stopping at the first rejected batch.
 *
 * @returns Every ID completed, or fails with `BatchedRunError` carrying the failing batch's cause,
 * its index, and the completed and remaining IDs.
 */
export function runBatchSequence<TId, TResult>(
  ids: readonly TId[],
  batches: readonly TId[][],
  auditBatchId: Id<"auditLogOperations">,
  runBatch: (batch: TId[], auditBatchId: Id<"auditLogOperations">) => Promise<TResult>,
): Effect.Effect<BatchedRunResult<TId>, BatchedRunError<TId>> {
  return Effect.gen(function* () {
    const completedIds: TId[] = [];

    for (const [batchIndex, batch] of batches.entries()) {
      yield* Effect.tryPromise({
        try: () => runBatch(batch, auditBatchId),
        catch: (cause) =>
          new BatchedRunError({
            operation: "runBatched",
            reason: completedIds.length === 0 ? "NoBatchCompleted" : "PartiallyCompleted",
            batchIndex,
            completedIds,
            remainingIds: ids.slice(completedIds.length),
            message: `Batch ${batchIndex + 1} of ${batches.length} failed. Retry the remaining items.`,
            cause,
          }),
      });

      completedIds.push(...batch);
    }

    return { completedIds, remainingIds: [] };
  });
}

/**
 * Executes `runBatch` sequentially in chunks of `batchSize` inside an audit operation and stops at
 * the first rejected batch.
 *
 * @returns Every ID completed, or fails with `AuditOperationRefused` when Convex refuses to open the
 * audit operation, or `BatchedRunError` as `runBatchSequence` does.
 */
export function runBatched<TId, TResult>(
  convex: ConvexReactClient,
  ids: readonly TId[],
  batchSize: number,
  runBatch: (batch: TId[], auditBatchId: Id<"auditLogOperations">) => Promise<TResult>,
): Effect.Effect<BatchedRunResult<TId>, BatchedRunFailure<TId>> {
  return Effect.suspend(() => {
    const batches = chunk(ids, batchSize);

    if (batches.length === 0) return Effect.succeed({ completedIds: [], remainingIds: [] });

    return withAuditOperation(
      convex,
      (auditBatchId) => runBatchSequence(ids, batches, auditBatchId, runBatch),
      batches.length,
    );
  });
}

/**
 * Turns a batched run into the progress callers act on: a full run or a partial run returns its
 * completed and remaining IDs, while a run refused before or at its first batch rethrows that
 * original rejection so the caller's confirmation or toast boundary shows it. A partial run reports an unexpected cause
 * and returns the failing batch's user-facing Convex reason, or a generic one, as `failureReason`.
 *
 * @throws {unknown} The audit operation's refusal, or the first batch's rejection when no batch
 * completed.
 */
export function batchedRunProgress<TId>(
  outcome: Result.Result<BatchedRunResult<TId>, BatchedRunFailure<TId>>,
): BatchedRunProgress<TId> {
  if (Result.isSuccess(outcome)) return outcome.success;

  return Match.valueTags(outcome.failure, {
    AuditOperationRefused: (refused): BatchedRunProgress<TId> => {
      throw refused.cause;
    },
    BatchedRunError: batchFailureProgress,
  });
}

function batchFailureProgress<TId>(failure: BatchedRunError<TId>): BatchedRunProgress<TId> {
  switch (failure.reason) {
    case "NoBatchCompleted":
      throw failure.cause;
    case "PartiallyCompleted":
      reportUnexpectedError(failure.cause);

      return {
        completedIds: failure.completedIds,
        remainingIds: failure.remainingIds,
        failureReason: getUserErrorMessage(
          failure.cause,
          "An unexpected error stopped the rest. Try again.",
        ),
      };
    default:
      return casesHandled(failure.reason);
  }
}
