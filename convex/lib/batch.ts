import type { TableNames } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

/** Default row batch size for paginated table deletion. */
export const DELETE_BATCH_SIZE = 200;

/** Deletes up to `limit` rows from `table` and returns `true` when fewer than `limit` rows were read. */
export async function deleteTableBatch(
  ctx: MutationCtx,
  table: TableNames,
  limit = DELETE_BATCH_SIZE,
): Promise<boolean> {
  const docs = await ctx.db.query(table).take(limit);
  await Promise.all(docs.map((doc) => ctx.db.delete(table, doc._id)));

  return docs.length < limit;
}
