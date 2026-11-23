import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

export async function getCurrentUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) return null;

  return await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();
}

export async function requireIdentity(ctx: QueryCtx | MutationCtx): Promise<UserIdentity> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) throw new ConvexError("Not authenticated");

  return identity;
}

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);

  if (!user) throw new ConvexError("Not authenticated");

  return user;
}

export async function getOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations"> | null> {
  return await ctx.db.query("organizations").first();
}

export async function requireOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations">> {
  const org = await getOrganization(ctx);

  if (!org) throw new ConvexError("Organisation is not set up");

  return org;
}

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

export async function getCurrentMembership(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"memberships"> | null> {
  const org = await getOrganization(ctx);

  if (!org) return null;

  return await getMembership(ctx, org._id);
}

export async function requireAdmin(
  ctx: QueryCtx | MutationCtx,
  orgId?: Id<"organizations">,
): Promise<Doc<"memberships">> {
  const membership = orgId ? await getMembership(ctx, orgId) : await getCurrentMembership(ctx);

  if (!membership) throw new ConvexError("You do not have access to this organisation");

  return membership;
}

export type AdminContext = {
  org: Doc<"organizations">;
  user: Doc<"users">;
  membership: Doc<"memberships">;
};

export async function requireAdminContext(ctx: QueryCtx | MutationCtx): Promise<AdminContext> {
  const org = await requireOrganization(ctx);
  const user = await getCurrentUser(ctx);

  if (!user) throw new ConvexError("You do not have access to this organisation");

  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
    .unique();

  if (!membership || membership.status !== "active") {
    throw new ConvexError("You do not have access to this organisation");
  }

  return { org, user, membership };
}

export async function requireAdminOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations">> {
  const { org } = await requireAdminContext(ctx);

  return org;
}
