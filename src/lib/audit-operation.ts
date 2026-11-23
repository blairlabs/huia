import type { ConvexReactClient } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportUnexpectedError } from "@/lib/error-tracking";

export async function withAuditOperation<Result>(
  convex: ConvexReactClient,
  run: (operationId: Id<"auditLogOperations">) => Promise<Result>,
  batches?: number,
): Promise<Result> {
  const operationId = await convex.mutation(api.auditLog.beginOperation, { batches });

  try {
    return await run(operationId);
  } finally {
    await convex
      .mutation(api.auditLog.finishOperation, { operationId })
      .catch(reportUnexpectedError);
  }
}
