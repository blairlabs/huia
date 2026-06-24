import { v } from "convex/values";
import { internalQuery } from "./_generated/server";

/** Data the confirmation email needs, looked up by ticket access token. */
export const confirmationData = internalQuery({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();
    if (!ticket) return null;
    const registration = await ctx.db.get(ticket.registrationId);
    if (!registration) return null;
    const event = await ctx.db.get(registration.eventId);
    if (!event) return null;
    const org = await ctx.db.get(event.orgId);
    if (!org) return null;
    return {
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
    };
  },
});
