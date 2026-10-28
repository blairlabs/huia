import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getCurrentMembership, requireAdmin, requireOrganization } from "./lib/auth";
import { upsertAdminMembership } from "./lib/memberships";

/** The caller's role in the club, or null when they have no access yet. */
export const current = query({
  args: {},
  handler: async (ctx): Promise<Doc<"memberships">["role"] | null> => {
    const membership = await getCurrentMembership(ctx);
    return membership?.role ?? null;
  },
});

/**
 * Everyone who has signed in, with their membership if they have one, newest
 * first so a just-created account is easy to find. The access screen lists
 * this, so an admin can grant or revoke.
 */
export const listPeople = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const page = await ctx.db.query("users").order("desc").paginate(paginationOpts);
    const people = await Promise.all(
      page.page.map(async (user) => ({
        user,
        membership: await ctx.db
          .query("memberships")
          .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
          .unique(),
      })),
    );
    return { ...page, page: people };
  },
});

/** Grants access. Anyone with access is an admin, so this makes them one. */
export const grant = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("User not found");
    await upsertAdminMembership(ctx, org._id, userId);
  },
});

/**
 * Revokes access by marking the membership inactive, so earlier check-ins that
 * reference it still resolve. The last admin cannot be revoked.
 */
export const revoke = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get(membershipId);
    if (!target) throw new ConvexError("Membership not found");
    await requireAdmin(ctx, target.orgId);
    if (target.status !== "active") return;

    // Two is enough to know whether this is the last active admin.
    const activeAdmins = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", target.orgId).eq("status", "active"))
      .take(2);
    if (activeAdmins.length <= 1) throw new ConvexError("The last admin cannot be revoked");

    await ctx.db.patch(membershipId, { status: "inactive", updatedAt: Date.now() });
  },
});
