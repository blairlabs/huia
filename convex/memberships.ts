import {
  csvExportMutation,
  memberMutation,
  memberQuery,
  publicQuery,
} from "@/convex/lib/functions";
import schema from "@/convex/schema";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { getCurrentMembership } from "@/convex/lib/auth";
import { assertOrgOwnership } from "@/convex/lib/events";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { grantMembership, revokeMembership } from "@/convex/lib/memberships";
import {
  accessDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import {
  currentAccessValidator,
  membershipRoleValidator,
  type CurrentAccess,
} from "@/shared/permissions";

export const current = publicQuery({
  args: {},
  returns: currentAccessValidator,
  handler: async (ctx): Promise<CurrentAccess> => {
    const membership = await getCurrentMembership(ctx);

    if (!membership) return { kind: "none" };

    return { kind: "member", role: membership.role };
  },
});

export const listPeople = memberQuery({
  permission: "access:manage",
  args: {},
  handler: async (ctx) => {
    const overRead = await ctx.db.query("users").order("desc").take(CAPPED_LIST_READ_LIMIT);
    const list = toCappedList(overRead);

    return {
      ...list,
      rows: await peopleWithMemberships(ctx, ctx.org._id, list.rows),
    };
  },
});

export const grant = memberMutation({
  permission: "access:manage",
  audit: { action: "Changed access", table: "memberships" },
  args: { userId: v.id("users"), role: membershipRoleValidator },
  handler: async (ctx, { userId, role }) => {
    const user = await ctx.db.get("users", userId);

    if (!user) throw new ConvexError("User not found");

    const { transition } = await grantMembership(ctx, ctx.org._id, userId, role);

    if (transition.kind !== "granted" && transition.kind !== "role-changed") return;

    await scheduleEventNotification(ctx, {
      orgId: ctx.org._id,
      kind: "membership.granted",
      person: user.name,
      role,
      url: accessDashboardUrl(),
    });
  },
});

export const revoke = memberMutation({
  permission: "access:manage",
  audit: { action: "Revoked access", table: "memberships" },
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get("memberships", membershipId);

    if (!target) throw new ConvexError("Membership not found");
    assertOrgOwnership(ctx, target.orgId);

    const transition = await revokeMembership(ctx, target);

    if (transition.kind !== "revoked") return;

    const user = await ctx.db.get("users", target.userId);

    if (!user) return;

    await scheduleEventNotification(ctx, {
      orgId: target.orgId,
      kind: "membership.revoked",
      person: user.name,
      role: transition.role,
      url: accessDashboardUrl(),
    });
  },
});

export const exportPage = csvExportMutation({
  exportLabel: "access",
  permission: "access:manage",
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
    if (paginationOpts.numItems > 500)
      throw new ConvexError("Cannot export more than 500 people at once");

    const result = await ctx.db.query("users").order("desc").paginate(paginationOpts);

    return {
      page: await peopleWithMemberships(ctx, ctx.org._id, result.page),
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
