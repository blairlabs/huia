import type { TableNames } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

export const DELETE_BATCH_SIZE = 200;

export async function deleteTableBatch(
  ctx: MutationCtx,
  table: TableNames,
  limit = DELETE_BATCH_SIZE,
): Promise<boolean> {
  const docs = await ctx.db.query(table).take(limit);
  await Promise.all(docs.map((doc) => ctx.db.delete(table, doc._id)));

  return docs.length < limit;
}
