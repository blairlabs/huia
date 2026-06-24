import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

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
  if (!user) throw new ConvexError("Not authenticated");
  return user;
}

export async function getCurrentWorkosUserId(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  const identity = await ctx.auth.getUserIdentity();
  return identity?.subject ?? null;
}

export async function getMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships"> | null> {
  const workosUserId = await getCurrentWorkosUserId(ctx);
  if (!workosUserId) return null;
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_workos_user", (q) =>
      q.eq("orgId", orgId).eq("workosUserId", workosUserId),
    )
    .unique();
  if (!membership || membership.status !== "active") return null;
  return membership;
}

export async function requireMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships">> {
  const membership = await getMembership(ctx, orgId);
  if (!membership) throw new ConvexError("Not a member of this organisation");
  return membership;
}

export async function requireOwner(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
): Promise<Doc<"memberships">> {
  const membership = await requireMembership(ctx, orgId);
  if (membership.role !== "owner") throw new ConvexError("This action requires owner permissions");
  return membership;
}
