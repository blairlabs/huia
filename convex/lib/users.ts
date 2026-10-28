import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type WorkosUserProfile = {
  workosUserId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  profilePictureUrl?: string;
};

/**
 * Creates or updates the user mirrored from a WorkOS profile. Shared by the
 * WorkOS webhook and `pnpm db:seed`, which may run after a sign-in has already
 * created the row through `users.ensureCurrent`.
 */
export async function upsertUserFromWorkos(
  ctx: MutationCtx,
  args: WorkosUserProfile,
): Promise<Id<"users">> {
  const existing = await ctx.db
    .query("users")
    .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
    .unique();
  const patch = { ...args, updatedAt: Date.now() };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("users", patch);
}
