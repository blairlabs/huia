import type { ConvexReactClient } from "convex/react";
import { Data, Effect } from "effect";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { tryConvexCall } from "@/lib/convex-refusal";
import { reportUnexpectedError } from "@/lib/error-tracking";

/** Failure returned when Convex refuses to open an audit operation with a user-facing reason, such as a revoked membership. */
export class AuditOperationRefused extends Data.TaggedError("AuditOperationRefused")<{
  readonly operation: "withAuditOperation";
  readonly cause: unknown;
}> {}

/**
 * Opens a multi-batch audit operation for `batches` mutations so their changes share one audit log
 * entry, and finishes it however `run` ends. A failure to finish it is reported and does not change
 * `run`'s outcome.
 *
 * @returns `run`'s outcome, failing with `run`'s errors, or with `AuditOperationRefused` when Convex
 * refuses to open the operation. Any other rejection while opening it is a defect.
 */
export function withAuditOperation<A, E>(
  convex: ConvexReactClient,
  run: (operationId: Id<"auditLogOperations">) => Effect.Effect<A, E>,
  batches: number,
): Effect.Effect<A, E | AuditOperationRefused> {
  return Effect.acquireUseRelease(
    tryConvexCall(
      () => convex.mutation(api.auditLog.beginOperation, { batches }),
      (cause) => new AuditOperationRefused({ operation: "withAuditOperation", cause }),
    ),
    run,
    (operationId) =>
      Effect.tryPromise({
        try: () => convex.mutation(api.auditLog.finishOperation, { operationId }),
        catch: (cause) => cause,
      }).pipe(Effect.catch((cause) => Effect.sync(() => reportUnexpectedError(cause)))),
  );
}
