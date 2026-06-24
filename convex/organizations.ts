import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { membershipRole, membershipStatus } from "./schema";
import { getCurrentUser, requireOwner, requireUser } from "./lib/auth";
import { isReservedSlug, slugify } from "./lib/slug";

async function uniqueSlug(ctx: { db: any }, base: string, excludeId?: string): Promise<string> {
  let candidate = slugify(base) || "org";
  if (isReservedSlug(candidate)) candidate = `${candidate}-org`;
  let suffix = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const existing = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q: any) => q.eq("slug", candidate))
      .unique();
    if (!existing || existing._id === excludeId) return candidate;
    suffix += 1;
    candidate = `${slugify(base)}-${suffix}`;
  }
}

/** Orgs the signed-in user actively belongs to, with their role. */
export const listForCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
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
  handler: async (ctx, { orgId }) => ctx.db.get(orgId),
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) =>
    ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique(),
});

/**
 * Create an organisation with the current user as its first owner.
 *
 * In production, organisation + membership identity is owned by WorkOS and
 * mirrored via webhooks; here we also record a WorkOS id when the caller has
 * already created the org through the WorkOS API. When absent we self-issue a
 * local id so the platform is usable before WorkOS org provisioning is wired.
 */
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
      slug: await uniqueSlug(ctx, name),
      updatedAt: Date.now(),
    });
    await ctx.db.insert("memberships", {
      orgId,
      userId: user._id,
      workosMembershipId: workosMembershipId ?? `local_${crypto.randomUUID()}`,
      role: "owner",
      status: "active",
      updatedAt: Date.now(),
    });
    const org = await ctx.db.get(orgId);
    return org;
  },
});

/** Update org branding (owner only). */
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

/** Upsert an org from WorkOS (organization.created / .updated, or mirror). */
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
      slug: await uniqueSlug(ctx, name),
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
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    for (const m of memberships) await ctx.db.delete(m._id);
    await ctx.db.delete(org._id);
  },
});

/** Upsert a membership from WorkOS, resolving WorkOS ids to Convex ids. */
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
