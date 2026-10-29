import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getCurrentMembership, requireAdmin, requireOrganization } from "./lib/auth";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "./lib/cappedList";
import { upsertAdminMembership } from "./lib/memberships";

export const current = query({
  args: {},
  handler: async (ctx): Promise<Doc<"memberships">["role"] | null> => {
    const membership = await getCurrentMembership(ctx);

    return membership?.role ?? null;
  },
});

export const listPeople = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const overRead = await ctx.db.query("users").order("desc").take(CAPPED_LIST_READ_LIMIT);
    const list = toCappedList(overRead);

    return {
      ...list,
      rows: await Promise.all(
        list.rows.map(async (user) => ({
          user,
          membership: await ctx.db
            .query("memberships")
            .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
            .unique(),
        })),
      ),
    };
  },
});

export const grant = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const user = await ctx.db.get("users", userId);

    if (!user) throw new ConvexError("User not found");
    await upsertAdminMembership(ctx, org._id, userId);
  },
});

export const revoke = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get("memberships", membershipId);

    if (!target) throw new ConvexError("Membership not found");
    await requireAdmin(ctx, target.orgId);

    if (target.status !== "active") return;

    const activeAdmins = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_status", (q) => q.eq("orgId", target.orgId).eq("status", "active"))
      .take(2);

    if (activeAdmins.length <= 1) throw new ConvexError("The last admin cannot be revoked");

    await ctx.db.patch("memberships", membershipId, { status: "inactive", updatedAt: Date.now() });
  },
});
