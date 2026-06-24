import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";

/** The signed-in user mirrored from WorkOS, or null. */
export const current = query({
  args: {},
  handler: async (ctx) => getCurrentUser(ctx),
});

/**
 * Mirror the authenticated identity into Convex. Webhooks keep this in sync in
 * production; calling this on app load makes the platform usable immediately
 * after first sign-in (and in environments without webhook delivery).
 */
export const ensureCurrent = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", identity.subject))
      .unique();
    const patch = {
      workosUserId: identity.subject,
      email: identity.email ?? existing?.email ?? "",
      firstName: identity.givenName ?? existing?.firstName,
      lastName: identity.familyName ?? existing?.lastName,
      profilePictureUrl: identity.pictureUrl ?? existing?.profilePictureUrl,
      updatedAt: Date.now(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("users", patch);
  },
});

/** Upsert a user from a WorkOS webhook (user.created / user.updated). */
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

/** Remove a user mirror on WorkOS user.deleted. */
export const deleteFromWorkos = internalMutation({
  args: { workosUserId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
      .unique();
    if (existing) await ctx.db.delete(existing._id);
  },
});
