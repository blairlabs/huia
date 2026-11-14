import { v } from "convex/values";
import { internalQuery } from "@/convex/_generated/server";
import { isAcceptingRegistrations } from "@/shared/event-status";

export const confirmationData = internalQuery({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();

    if (!ticket) return null;
    const registration = await ctx.db.get("registrations", ticket.registrationId);

    if (!registration) return null;
    const event = await ctx.db.get("events", registration.eventId);

    if (!event) return null;
    const org = await ctx.db.get("organizations", event.orgId);

    if (!org) return null;

    return {
      ticketId: ticket._id,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
      refundPolicyUrl: org.refundPolicyUrl ?? null,
    };
  },
});

export const waitlistOpenData = internalQuery({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry || entry.notifiedAt !== undefined || entry.notificationQueuedAt === undefined) {
      return null;
    }

    const event = await ctx.db.get("events", entry.eventId);

    if (!event || !isAcceptingRegistrations(event.status)) return null;
    const org = await ctx.db.get("organizations", event.orgId);

    if (!org) return null;

    return {
      recipientName: entry.name,
      recipientEmail: entry.email,
      notificationQueuedAt: entry.notificationQueuedAt,
      eventName: event.name,
      eventSlug: event.slug,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
    };
  },
});
