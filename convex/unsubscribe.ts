import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

// The unsubscribe token is the capability: these are intentionally public (no
// auth) so a participant can manage their email preferences from a link. The
// responses never include the participant's email address.
async function registrationForToken(
  ctx: QueryCtx | MutationCtx,
  token: string,
): Promise<Doc<"registrations"> | null> {
  return ctx.db
    .query("registrations")
    .withIndex("by_unsubscribe_token", (q) => q.eq("unsubscribeToken", token))
    .unique();
}

async function setRegistrationUnsubscribed(
  ctx: MutationCtx,
  registration: Doc<"registrations">,
  unsubscribed: boolean,
): Promise<void> {
  const isUnsubscribed = registration.unsubscribedAt !== undefined;
  if (isUnsubscribed === unsubscribed) return;

  const now = Date.now();
  await ctx.db.patch(registration._id, {
    unsubscribedAt: unsubscribed ? now : undefined,
    updatedAt: now,
  });

  const event = await ctx.db.get(registration.eventId);
  if (event) {
    await ctx.db.patch(event._id, {
      unsubscribedCount: Math.max(0, event.unsubscribedCount + (unsubscribed ? 1 : -1)),
      updatedAt: now,
    });
  }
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
      participantName: registration.attendeeName,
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
    await setRegistrationUnsubscribed(ctx, registration, unsubscribed);
    return { unsubscribed };
  },
});

// RFC 8058 one-click unsubscribe, called from the List-Unsubscribe-Post
// endpoint in http.ts. Returns whether the token matched a registration.
export const unsubscribeOneClick = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const registration = await registrationForToken(ctx, token);
    if (!registration) return false;
    await setRegistrationUnsubscribed(ctx, registration, true);
    return true;
  },
});
