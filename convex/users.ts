import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";

export const current = query({
  args: {},
  handler: async (ctx) => getCurrentUser(ctx),
});

export const ensureCurrent = mutation({
  args: {
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    profilePictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, profile) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated");
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", identity.subject))
      .unique();
    const fields = {
      workosUserId: identity.subject,
      email: profile.email ?? identity.email ?? existing?.email ?? "",
      firstName: profile.firstName ?? identity.givenName ?? existing?.firstName,
      lastName: profile.lastName ?? identity.familyName ?? existing?.lastName,
      profilePictureUrl:
        profile.profilePictureUrl ?? identity.pictureUrl ?? existing?.profilePictureUrl,
    };
    if (existing) {
      // This runs on every authenticated client mount. Skip the write when
      // nothing changed so concurrent mounts (multiple tabs/refreshes) don't
      // contend on the same user document and trigger OCC retries.
      const unchanged =
        existing.email === fields.email &&
        existing.firstName === fields.firstName &&
        existing.lastName === fields.lastName &&
        existing.profilePictureUrl === fields.profilePictureUrl;
      if (!unchanged) {
        await ctx.db.patch(existing._id, { ...fields, updatedAt: Date.now() });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", { ...fields, updatedAt: Date.now() });
  },
});

export const upsertFromWorkos = internalMutation({
  args: {
    workosUserId: v.string(),
    email: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    profilePictureUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
      .unique();
    const patch = { ...args, updatedAt: Date.now() };
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("users", patch);
  },
});

export const deleteFromWorkos = internalMutation({
  args: { workosUserId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
      .unique();
    if (!existing) return;
    // Remove the user's memberships so they are not left dangling (later reads
    // resolve membership.userId to a deleted user).
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", existing._id))
      .collect();
    await Promise.all(memberships.map((m) => ctx.db.delete(m._id)));
    await ctx.db.delete(existing._id);
  },
});
