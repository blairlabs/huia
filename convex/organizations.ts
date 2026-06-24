import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { membershipRole, membershipStatus } from "./schema";
import { getCurrentWorkosUserId, requireMembership, requireOwner, requireUser } from "./lib/auth";
import { LIST_LIMIT } from "./lib/limits";
import { uniqueSlug } from "./lib/slug";
import type { MutationCtx } from "./_generated/server";

function uniqueOrgSlug(ctx: MutationCtx, base: string): Promise<string> {
  return uniqueSlug(base, "org", (slug) =>
    ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique(),
  );
}

export const listForCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const workosUserId = await getCurrentWorkosUserId(ctx);
    if (!workosUserId) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_workos_user", (q) => q.eq("workosUserId", workosUserId))
      .take(LIST_LIMIT);
    const active = memberships.filter((m) => m.status === "active");
    const orgs = await Promise.all(
      active.map(async (m) => {
        const org = await ctx.db.get(m.orgId);
        return org ? { ...org, role: m.role } : null;
      }),
    );
    return orgs.filter((o): o is NonNullable<typeof o> => o !== null);
  },
});

export const getById = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    return ctx.db.get(orgId);
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) =>
    ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique(),
});

export const create = mutation({
  args: {
    name: v.string(),
    workosOrgId: v.optional(v.string()),
    workosMembershipId: v.optional(v.string()),
  },
  handler: async (ctx, { name, workosOrgId, workosMembershipId }) => {
    const user = await requireUser(ctx);
    const orgId = await ctx.db.insert("organizations", {
      workosOrgId: workosOrgId ?? `local_${crypto.randomUUID()}`,
      name,
      slug: await uniqueOrgSlug(ctx, name),
      updatedAt: Date.now(),
    });
    await ctx.db.insert("memberships", {
      orgId,
      userId: user._id,
      workosUserId: user.workosUserId,
      workosMembershipId: workosMembershipId ?? `local_${crypto.randomUUID()}`,
      role: "owner",
      status: "active",
      updatedAt: Date.now(),
    });
    return await ctx.db.get(orgId);
  },
});

export const updateBranding = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    logoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, { orgId, ...rest }) => {
    await requireOwner(ctx, orgId);
    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (rest.name !== undefined) patch.name = rest.name;
    if (rest.accentColor !== undefined) patch.accentColor = rest.accentColor;
    if (rest.logoStorageId !== undefined) patch.logoStorageId = rest.logoStorageId;
    await ctx.db.patch(orgId, patch);
  },
});

export const upsertFromWorkos = internalMutation({
  args: { workosOrgId: v.string(), name: v.string() },
  handler: async (ctx, { workosOrgId, name }) => {
    const existing = await ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", workosOrgId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { name, updatedAt: Date.now() });
      return existing._id;
    }
    return await ctx.db.insert("organizations", {
      workosOrgId,
      name,
      slug: await uniqueOrgSlug(ctx, name),
      updatedAt: Date.now(),
    });
  },
});

export const deleteFromWorkos = internalMutation({
  args: { workosOrgId: v.string() },
  handler: async (ctx, { workosOrgId }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", workosOrgId))
      .unique();
    if (!org) return;
    // Cascade-delete events (and their registrations/tickets/fields) so they are
    // not orphaned. Each event tears itself down in batches via its own cascade.
    const events = await ctx.db
      .query("events")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    for (const event of events) {
      await ctx.scheduler.runAfter(0, internal.events.cascadeDelete, { eventId: event._id });
    }
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    for (const m of memberships) await ctx.db.delete(m._id);
    await ctx.db.delete(org._id);
  },
});

export const upsertMembershipFromWorkos = internalMutation({
  args: {
    workosMembershipId: v.string(),
    workosOrgId: v.string(),
    workosUserId: v.string(),
    role: membershipRole,
    status: membershipStatus,
  },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", args.workosOrgId))
      .unique();
    const user = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
      .unique();
    if (!org || !user) throw new ConvexError("Cannot mirror membership before org/user exist");

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", args.workosMembershipId))
      .unique();
    const patch = {
      orgId: org._id,
      userId: user._id,
      workosUserId: args.workosUserId,
      workosMembershipId: args.workosMembershipId,
      role: args.role,
      status: args.status,
      updatedAt: Date.now(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("memberships", patch);
  },
});

export const deleteMembershipFromWorkos = internalMutation({
  args: { workosMembershipId: v.string() },
  handler: async (ctx, { workosMembershipId }) => {
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", workosMembershipId))
      .unique();
    if (existing) await ctx.db.delete(existing._id);
  },
});
