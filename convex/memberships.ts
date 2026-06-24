import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { membershipRole } from "./schema";
import { getMembership, requireMembership, requireOwner } from "./lib/auth";

/** Members of an org with their user details (any active member may view). */
export const listForOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    return Promise.all(
      memberships.map(async (m) => {
        const user = await ctx.db.get(m.userId);
        return { ...m, user };
      }),
    );
  },
});

/** The caller's role in an org, or null if not a member. */
export const myRole = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const membership = await getMembership(ctx, orgId);
    return membership?.role ?? null;
  },
});

/** Change a member's role (owner only); keep at least one owner. */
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

async function countActiveOwners(ctx: { db: any }, orgId: string): Promise<number> {
  const memberships = await ctx.db
    .query("memberships")
    .withIndex("by_org", (q: any) => q.eq("orgId", orgId))
    .collect();
  return memberships.filter((m: any) => m.role === "owner" && m.status === "active").length;
}
