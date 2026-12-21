import type { ConvexReactClient } from "convex/react";
import { Effect } from "effect";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportUnexpectedError } from "@/lib/error-tracking";

/**
 * Opens a multi-batch audit operation for `batches` mutations so their changes share one audit log
 * entry, and finishes it however `run` ends. Opening the operation is not translated: its rejection
 * is a defect. A failure to finish it is reported and does not change `run`'s outcome.
 *
 * @returns `run`'s outcome, failing with `run`'s errors.
 */
export function withAuditOperation<A, E>(
  convex: ConvexReactClient,
  run: (operationId: Id<"auditLogOperations">) => Effect.Effect<A, E>,
  batches: number,
): Effect.Effect<A, E> {
  return Effect.acquireUseRelease(
    Effect.promise(() => convex.mutation(api.auditLog.beginOperation, { batches })),
    run,
    (operationId) =>
      Effect.tryPromise({
        try: () => convex.mutation(api.auditLog.finishOperation, { operationId }),
        catch: (cause) => cause,
      }).pipe(Effect.catch((cause) => Effect.sync(() => reportUnexpectedError(cause)))),
  );
}
