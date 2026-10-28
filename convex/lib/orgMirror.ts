import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { uniqueSlug } from "./slug";

type MembershipRole = Doc<"memberships">["role"];
type MembershipStatus = Doc<"memberships">["status"];

export function uniqueOrgSlug(ctx: MutationCtx, base: string): Promise<string> {
  return uniqueSlug(base, "org", (slug) =>
    ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique(),
  );
}

/**
 * Creates or updates the organisation mirrored from WorkOS. Shared by the
 * WorkOS webhook and `pnpm db:seed`, so a seed rerun after a sign-in or a
 * runtime provision updates the existing row instead of adding another.
 */
export async function upsertOrganizationFromWorkos(
  ctx: MutationCtx,
  args: { workosOrgId: string; name: string; externalId?: string },
): Promise<Id<"organizations">> {
  const existing = await ctx.db
    .query("organizations")
    .withIndex("by_workos_id", (q) => q.eq("workosOrgId", args.workosOrgId))
    .unique();
  if (existing) {
    await ctx.db.patch(existing._id, { name: args.name, updatedAt: Date.now() });
    return existing._id;
  }

  if (args.externalId) {
    const linked = await ctx.db.get(args.externalId as Id<"organizations">);
    if (linked) {
      await ctx.db.patch(linked._id, {
        workosOrgId: args.workosOrgId,
        name: args.name,
        updatedAt: Date.now(),
      });
      return linked._id;
    }
  }

  return await ctx.db.insert("organizations", {
    workosOrgId: args.workosOrgId,
    name: args.name,
    slug: await uniqueOrgSlug(ctx, args.name),
    publicEventCount: 0,
    updatedAt: Date.now(),
  });
}

/**
 * Creates or updates the membership mirrored from WorkOS. Shared by the
 * WorkOS webhook and `pnpm db:seed`.
 */
export async function upsertMembershipFromWorkos(
  ctx: MutationCtx,
  args: {
    workosMembershipId: string;
    workosOrgId: string;
    workosUserId: string;
    role: MembershipRole;
    status: MembershipStatus;
  },
): Promise<Id<"memberships">> {
  const [org, user] = await Promise.all([
    ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", args.workosOrgId))
      .unique(),
    ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
      .unique(),
  ]);
  if (!org || !user) throw new ConvexError("Cannot mirror membership before org/user exist");

  let existing = await ctx.db
    .query("memberships")
    .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", args.workosMembershipId))
    .unique();
  if (!existing) {
    existing = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_workos_user", (q) =>
        q.eq("orgId", org._id).eq("workosUserId", args.workosUserId),
      )
      .unique();
  }

  const patch = {
    orgId: org._id,
    userId: user._id,
    workosUserId: args.workosUserId,
    workosMembershipId: args.workosMembershipId,
    // Local role is authoritative once a membership exists; WorkOS role
    // changes are not mirrored back into Convex.
    role: existing?.role ?? args.role,
    status: args.status,
    updatedAt: Date.now(),
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("memberships", patch);
}

/** Stores a Stripe account id unless one is already set, returning the winner. */
export async function setOrganizationStripeAccountId(
  ctx: MutationCtx,
  args: { orgId: Id<"organizations">; stripeAccountId: string },
): Promise<string> {
  const org = await ctx.db.get(args.orgId);
  // Only write when no account id is stored yet; otherwise a concurrent caller
  // already won, so return the persisted id and discard this duplicate.
  if (org?.stripeAccountId) return org.stripeAccountId;
  await ctx.db.patch(args.orgId, {
    stripeAccountId: args.stripeAccountId,
    updatedAt: Date.now(),
  });
  return args.stripeAccountId;
}

/** Mirrors the merchant capability status a Stripe account event reports. */
export async function updateOrganizationStripeStatus(
  ctx: MutationCtx,
  args: { stripeAccountId: string; paymentsEnabled: boolean },
): Promise<void> {
  const org = await ctx.db
    .query("organizations")
    .withIndex("by_stripe_account", (q) => q.eq("stripeAccountId", args.stripeAccountId))
    .unique();
  if (!org) return;
  await ctx.db.patch(org._id, {
    stripePaymentsEnabled: args.paymentsEnabled,
    updatedAt: Date.now(),
  });
}
