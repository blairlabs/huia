import type { TableNames } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Rows deleted per transaction; well inside Convex's mutation limits. */
export const DELETE_BATCH_SIZE = 200;

/**
 * Deletes up to `limit` documents from `table`. Returns true once the table is
 * empty, so a caller can stop instead of scheduling another batch.
 */
export async function deleteTableBatch<T extends TableNames>(
  ctx: MutationCtx,
  table: T,
  limit = DELETE_BATCH_SIZE,
): Promise<boolean> {
  const docs = await ctx.db.query(table).take(limit);
  await Promise.all(docs.map((doc) => ctx.db.delete(doc._id)));
  return docs.length < limit;
}
