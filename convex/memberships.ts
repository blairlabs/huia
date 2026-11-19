import schema from "@/convex/schema";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { mutation, query } from "@/convex/_generated/server";
import { getCurrentMembership, requireAdmin, requireOrganization } from "@/convex/lib/auth";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { grantAdminMembership, revokeAdminMembership } from "@/convex/lib/memberships";
import {
  accessDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";

export const current = query({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const membership = await getCurrentMembership(ctx);

    return membership !== null;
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
      rows: await peopleWithMemberships(ctx, org._id, list.rows),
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

    const { transition } = await grantAdminMembership(ctx, org._id, userId);

    if (transition.kind !== "granted") return;

    await scheduleEventNotification(ctx, {
      orgId: org._id,
      kind: "membership.granted",
      person: user.name,
      url: accessDashboardUrl(),
    });
  },
});

export const revoke = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get("memberships", membershipId);

    if (!target) throw new ConvexError("Membership not found");
    await requireAdmin(ctx, target.orgId);

    const transition = await revokeAdminMembership(ctx, target);

    if (transition.kind !== "revoked") return;

    const user = await ctx.db.get("users", target.userId);

    if (!user) return;

    await scheduleEventNotification(ctx, {
      orgId: target.orgId,
      kind: "membership.revoked",
      person: user.name,
      url: accessDashboardUrl(),
    });
  },
});

export const exportPage = query({
  args: {
    paginationOpts: v.object({ numItems: v.number(), cursor: v.union(v.string(), v.null()) }),
  },
  returns: v.object({
    page: v.array(
      v.object({
        user: schema.doc("users"),
        membership: v.union(schema.doc("memberships"), v.null()),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { paginationOpts }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);

    if (paginationOpts.numItems > 500)
      throw new ConvexError("Cannot export more than 500 people at once");

    const result = await ctx.db.query("users").order("desc").paginate(paginationOpts);

    return {
      page: await peopleWithMemberships(ctx, org._id, result.page),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

async function peopleWithMemberships(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  users: Doc<"users">[],
) {
  return await Promise.all(
    users.map(async (user) => ({
      user,
      membership: await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", user._id))
        .unique(),
    })),
  );
}
