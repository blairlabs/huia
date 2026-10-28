import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { membershipRole } from "./schema";
import { getMembership, requireMembership, requireOwner, requireUser } from "./lib/auth";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "./lib/cappedList";

export const listForOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    const overRead = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .take(CAPPED_LIST_READ_LIMIT);
    const list = toCappedList(overRead);
    return {
      ...list,
      rows: await Promise.all(
        list.rows.map(async (m) => {
          const user = await ctx.db.get(m.userId);
          return { ...m, user };
        }),
      ),
    };
  },
});

export const myRole = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const membership = await getMembership(ctx, orgId);
    return membership?.role ?? null;
  },
});

export const changeRole = mutation({
  args: { membershipId: v.id("memberships"), role: membershipRole },
  handler: async (ctx, { membershipId, role }) => {
    const target = await ctx.db.get(membershipId);
    if (!target) throw new ConvexError("Membership not found");
    await requireOwner(ctx, target.orgId);

    if (target.role === "owner" && role === "member") {
      const owners = await countActiveOwners(ctx, target.orgId);
      if (owners <= 1) throw new ConvexError("An organisation must keep at least one owner");
    }
    await ctx.db.patch(membershipId, { role, updatedAt: Date.now() });
  },
});

export const remove = mutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const target = await ctx.db.get(membershipId);
    if (!target) throw new ConvexError("Membership not found");
    const actor = await requireOwner(ctx, target.orgId);
    if (target._id === actor._id) {
      throw new ConvexError("Use leave organisation to remove yourself");
    }
    if (target.role === "owner") {
      const owners = await countActiveOwners(ctx, target.orgId);
      if (owners <= 1) throw new ConvexError("An organisation must keep at least one owner");
    }
    await deleteMembership(ctx, target);
  },
});

export const leave = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const membership = await requireMembership(ctx, orgId);
    const user = await requireUser(ctx);
    if (membership.userId !== user._id) {
      throw new ConvexError("Membership does not belong to the current user");
    }
    if (membership.role === "owner") {
      const owners = await countActiveOwners(ctx, orgId);
      if (owners <= 1) {
        throw new ConvexError(
          "Transfer ownership or delete the organisation before leaving as the only owner",
        );
      }
    }
    await deleteMembership(ctx, membership);
  },
});

async function deleteMembership(ctx: MutationCtx, membership: Doc<"memberships">) {
  const org = await ctx.db.get(membership.orgId);
  await ctx.db.delete(membership._id);
  // A `local_` id was never created in WorkOS. The org and user ids let the
  // action find the emulator's membership when a restart minted a new id.
  if (
    !org ||
    membership.workosMembershipId.startsWith("local_") ||
    org.workosOrgId.startsWith("local_")
  ) {
    return;
  }
  await ctx.scheduler.runAfter(0, internal.workos.deleteOrganizationMembershipFromWorkos, {
    workosMembershipId: membership.workosMembershipId,
    workosOrgId: org.workosOrgId,
    workosUserId: membership.workosUserId,
  });
}

async function countActiveOwners(ctx: QueryCtx, orgId: Id<"organizations">): Promise<number> {
  const memberships = await ctx.db
    .query("memberships")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .collect();
  return memberships.filter((m) => m.role === "owner" && m.status === "active").length;
}
