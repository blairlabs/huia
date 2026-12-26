import { memberMutation, memberQuery, publicQuery } from "@/convex/lib/functions";
import schema from "@/convex/schema";
import { v, ConvexError } from "convex/values";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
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
import { currentAccessValidator, membershipRoleValidator } from "@/shared/permissions";
import type { CurrentAccess } from "@/shared/permissions";

/** Return the signed-in user's active Membership role, or `{ kind: "none" }` when unauthenticated or lacking active Access. */
export const current = publicQuery({
  args: {},
  returns: currentAccessValidator,
  handler: async (ctx): Promise<CurrentAccess> => {
    const membership = await getCurrentMembership(ctx, "read");

    if (!membership) return { kind: "none" };

    return { kind: "member", role: membership.role };
  },
});

/** List recent users in descending order paired with their Organisation Membership, capped at the shared list limit. */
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

/**
 * Grant or update a user's active Membership role and schedule a Notification when Access is newly granted or changed.
 *
 * @throws {ConvexError} When the user does not exist or the change would demote the last active Admin, so no audit entry is recorded.
 */
export const grant = memberMutation({
  permission: "access:manage",
  audit: { action: "Changed access", table: "memberships" },
  args: { userId: v.id("users"), role: membershipRoleValidator },
  handler: async (ctx, { userId, role }) => {
    const user = await ctx.db.get("users", userId);

    if (!user) throw new ConvexError("User not found");

    const granted = await grantMembership(ctx, ctx.org._id, userId, role);

    if (Result.isFailure(granted)) {
      throw Match.valueTags(granted.failure, {
        LastActiveAdminError: () =>
          new ConvexError("The last admin cannot be demoted. Make another person an admin first."),
      });
    }

    const { transition } = granted.success;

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

/**
 * Revoke an active Membership and the user's Connected apps, and schedule a Notification if the revocation changed state.
 *
 * @throws {ConvexError} When the Membership does not exist, belongs to another Organisation, or is the last active Admin, so no audit entry is recorded.
 */
export const revoke = memberMutation({
  permission: "access:manage",
  audit: { action: "Revoked access", table: "memberships" },
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get("memberships", membershipId);

    if (!target) throw new ConvexError("Membership not found");
    assertOrgOwnership(ctx, target.orgId);

    const revoked = await revokeMembership(ctx, target);

    if (Result.isFailure(revoked)) {
      throw Match.valueTags(revoked.failure, {
        LastActiveAdminError: () =>
          new ConvexError("The last admin cannot be revoked. Make another person an admin first."),
      });
    }

    const transition = revoked.success;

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

/** Paginate users with their Organisation Membership for Access export, rejecting page sizes above 500. */
export const exportPage = memberQuery({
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
