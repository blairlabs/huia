import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The authenticated WorkOS user, mirrored into Convex, or null if signed out. */
export async function getCurrentUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_workos_id", (q) => q.eq("workosUserId", identity.subject))
    .unique();
}

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new Error("Not authenticated");
  return user;
}

/** The caller's active membership in an org, or null. */
export async function getMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships"> | null> {
  const user = await getCurrentUser(ctx);
  if (!user) return null;
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", user._id))
    .unique();
  if (!membership || membership.status !== "active") return null;
  return membership;
}

/** Require an active membership (owner or member) in the org. */
export async function requireMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships">> {
  const membership = await getMembership(ctx, orgId);
  if (!membership) throw new Error("Not a member of this organisation");
  return membership;
}

/** Require an active `owner` membership in the org. */
export async function requireOwner(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships">> {
  const membership = await requireMembership(ctx, orgId);
  if (membership.role !== "owner") throw new Error("This action requires owner permissions");
  return membership;
}
