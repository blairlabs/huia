import { ConvexReactClient } from "convex/react";
import { ConvexError } from "convex/values";
import { Result } from "effect";
import { expect, test, vi } from "vite-plus/test";
import { AuditOperationRefused } from "@/lib/audit-operation";
import { asId } from "@/shared/ids";
import { chunk } from "@/lib/chunk";
import { batchedRunProgress, runBatched, runBatchSequence } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import type { BatchedRunError } from "@/lib/run-batched";
import { shouldNeverHappen } from "@/shared/defects";

const AUDIT_BATCH_ID = asId<"auditLogOperations">("audit-1");
const IDS = [1, 2, 3, 4, 5];

function failureOf<A>(result: Result.Result<A, BatchedRunError<number>>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

test("completes every batch in order", async () => {
  const seen: number[][] = [];

  const result = await runClientEffect(
    runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, (batch) => {
      seen.push(batch);

      return Promise.resolve();
    }),
  );

  expect(Result.getOrThrow(result)).toEqual({ completedIds: IDS, remainingIds: [] });
  expect(seen).toEqual([[1, 2], [3, 4], [5]]);
});

test("a failure in the first batch returns NoBatchCompleted with the cause and every ID remaining", async () => {
  const cause = new Error("first batch rejected");

  const failure = failureOf(
    await runClientEffect(
      runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, () => Promise.reject(cause)),
    ),
  );

  expect(failure._tag).toBe("BatchedRunError");
  expect(failure).toMatchObject({
    operation: "runBatched",
    reason: "NoBatchCompleted",
    batchIndex: 0,
    completedIds: [],
    remainingIds: IDS,
    cause,
  });
});

test("a failure after earlier batches returns PartiallyCompleted keeping the failing cause and stopping", async () => {
  const cause = new Error("second batch rejected");

  const runBatch = vi.fn<(batch: number[]) => Promise<void>>((batch) =>
    batch[0] === 3 ? Promise.reject(cause) : Promise.resolve(),
  );

  const failure = failureOf(
    await runClientEffect(runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, runBatch)),
  );

  expect(failure).toMatchObject({
    reason: "PartiallyCompleted",
    batchIndex: 1,
    completedIds: [1, 2],
    remainingIds: [3, 4, 5],
    cause,
  });
  expect(runBatch).toHaveBeenCalledTimes(2);
});

test("an invalid batch size is a defect that propagates instead of a failure result", async () => {
  const convex = new ConvexReactClient("https://example.convex.cloud");
  const runBatch = vi.fn<(batch: number[]) => Promise<void>>(() => Promise.resolve());

  await expect(runClientEffect(runBatched(convex, IDS, 0, runBatch))).rejects.toThrow(
    "Chunk size must be a positive integer",
  );
  expect(runBatch).not.toHaveBeenCalled();
  await convex.close();
});

test("batchedRunProgress rethrows the first batch's original rejection", async () => {
  const cause = new Error("first batch rejected");

  const outcome = await runClientEffect(
    runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, () => Promise.reject(cause)),
  );

  expect(() => batchedRunProgress(outcome)).toThrow(cause);
});

test("batchedRunProgress returns partial progress with a generic reason, not the message of an unexpected error", async () => {
  const outcome = await runClientEffect(
    runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, (batch) =>
      batch[0] === 3 ? Promise.reject(new Error("internal detail")) : Promise.resolve(),
    ),
  );

  expect(batchedRunProgress(outcome)).toEqual({
    completedIds: [1, 2],
    remainingIds: [3, 4, 5],
    failureReason: "An unexpected error stopped the rest. Try again.",
  });
});

test("batchedRunProgress keeps a later batch's user-facing reason with the partial progress", async () => {
  const outcome = await runClientEffect(
    runBatchSequence(IDS, chunk(IDS, 2), AUDIT_BATCH_ID, (batch) =>
      batch[0] === 3
        ? Promise.reject(new ConvexError("Registrations must belong to the same event"))
        : Promise.resolve(),
    ),
  );

  expect(batchedRunProgress(outcome)).toMatchObject({
    completedIds: [1, 2],
    remainingIds: [3, 4, 5],
    failureReason: "Registrations must belong to the same event",
  });
});

class RejectingConvexClient extends ConvexReactClient {
  constructor(readonly rejection: Error) {
    super("https://example.convex.cloud");
  }

  override mutation(): Promise<never> {
    return Promise.reject(this.rejection);
  }
}

test("a refused audit operation fails with AuditOperationRefused before any batch runs, and batchedRunProgress rethrows the refusal", async () => {
  const refusal = new ConvexError("You no longer have access to this organisation");
  const convex = new RejectingConvexClient(refusal);
  const runBatch = vi.fn<(batch: number[]) => Promise<void>>(() => Promise.resolve());

  const outcome = await runClientEffect(runBatched(convex, IDS, 2, runBatch));

  expect(Result.isFailure(outcome) && outcome.failure).toEqual(
    new AuditOperationRefused({ operation: "withAuditOperation", cause: refusal }),
  );
  expect(runBatch).not.toHaveBeenCalled();
  expect(() => batchedRunProgress(outcome)).toThrow(refusal);
  await convex.close();
});

test("an unexpected audit operation rejection rejects the run", async () => {
  const cause = new TypeError("Failed to fetch");
  const convex = new RejectingConvexClient(cause);

  await expect(runClientEffect(runBatched(convex, IDS, 2, () => Promise.resolve()))).rejects.toBe(
    cause,
  );
  await convex.close();
});
