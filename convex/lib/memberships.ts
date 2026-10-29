import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export async function upsertAdminMembership(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<Id<"memberships">> {
  const existing = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();

  if (existing?.status === "active") return existing._id;

  const now = Date.now();

  if (existing) {
    await ctx.db.patch("memberships", existing._id, {
      role: "admin",
      status: "active",
      updatedAt: now,
    });

    return existing._id;
  }

  return await ctx.db.insert("memberships", {
    orgId,
    userId,
    role: "admin",
    status: "active",
    updatedAt: now,
  });
}
