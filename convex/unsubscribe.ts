import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { eventUnsubscribedCount } from "./lib/events";

// The unsubscribe token is the capability: these are intentionally public (no
// auth) so an attendee can manage their email preferences from a link.
async function registrationForToken(
  ctx: QueryCtx | MutationCtx,
  token: string,
): Promise<Doc<"registrations"> | null> {
  return ctx.db
    .query("registrations")
    .withIndex("by_unsubscribe_token", (q) => q.eq("unsubscribeToken", token))
    .unique();
}

export const getByToken = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const registration = await registrationForToken(ctx, token);
    if (!registration) return null;
    const event = await ctx.db.get(registration.eventId);
    if (!event) return null;
    const org = await ctx.db.get(event.orgId);
    if (!org) return null;
    return {
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      eventName: event.name,
      orgName: org.name,
      unsubscribed: registration.unsubscribedAt !== undefined,
    };
  },
});

export const setUnsubscribed = mutation({
  args: { token: v.string(), unsubscribed: v.boolean() },
  handler: async (ctx, { token, unsubscribed }) => {
    const registration = await registrationForToken(ctx, token);
    if (!registration) throw new ConvexError("Unsubscribe link is no longer valid");
    const isUnsubscribed = registration.unsubscribedAt !== undefined;
    if (isUnsubscribed === unsubscribed) return { unsubscribed };

    const now = Date.now();
    await ctx.db.patch(registration._id, {
      unsubscribedAt: unsubscribed ? now : undefined,
      updatedAt: now,
    });

    const event = await ctx.db.get(registration.eventId);
    if (event) {
      await ctx.db.patch(event._id, {
        unsubscribedCount: Math.max(
          0,
          eventUnsubscribedCount(event) + (unsubscribed ? 1 : -1),
        ),
        updatedAt: now,
      });
    }

    return { unsubscribed };
  },
});
