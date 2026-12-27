import { v } from "convex/values";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalQuery } from "@/convex/_generated/server";
import type { QueryCtx } from "@/convex/_generated/server";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { canEmailWaitlist } from "@/convex/lib/waitlistEmails";
import { shouldNeverHappen } from "@/shared/defects";
import { eventSchedule } from "@/shared/event-schedule";
import { isPublicEventStatus } from "@/shared/event-status";

/** Load Ticket, Registration, Event, and Organisation branding data needed to render a confirmation or Ticket-validity email by `accessToken`, returning `null` if any record is missing or the Event is being deleted. `calendarStampedAt` is the resend reservation's request time when `resendId` is given, otherwise the Ticket's creation time, so retries of one send share it. */
export const confirmationData = internalQuery({
  args: { accessToken: v.string(), resendId: v.optional(v.id("confirmationResends")) },
  handler: async (ctx, { accessToken, resendId }) => {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();

    if (!ticket) return null;
    const registration = await ctx.db.get("registrations", ticket.registrationId);

    if (!registration) return null;
    const event = await ctx.db.get("events", registration.eventId);

    if (!event || event.deletingAt !== undefined) return null;
    const org = await ctx.db.get("organizations", event.orgId);

    if (!org) return null;
    const resend = resendId ? await ctx.db.get("confirmationResends", resendId) : null;

    return {
      ticketId: ticket._id,
      calendarStampedAt: resend?.lastRequestedAt ?? ticket._creationTime,
      restriction: ticket.restriction?.kind ?? null,
      attendeeName: registration.attendeeName,
      attendeeEmail: registration.attendeeEmail,
      eventName: event.name,
      calendarEvent: { ...eventSchedule(event), name: event.name, location: event.location },
      publicEventSlug: isPublicEventStatus(event.status) ? event.slug : null,
      timeZone: org.timeZone,
      contactEmail: event.contactEmail ?? null,
      brand: await emailBrandFor(ctx, org),
      refundPolicyUrl: org.refundPolicyUrl ?? null,
    };
  },
});

/** Load what every opening email to an Event's Waitlist shares, or `null` when the Event is gone or can no longer email its Waitlist. */
async function waitlistOpenEventData(ctx: QueryCtx, eventId: Id<"events">) {
  const event = await ctx.db.get("events", eventId);

  if (!event || !canEmailWaitlist(await withRegistrationCounts(ctx, event))) return null;
  const org = await ctx.db.get("organizations", event.orgId);

  if (!org) return shouldNeverHappen("Missing organisation for event");

  return {
    eventName: event.name,
    eventSlug: event.slug,
    contactEmail: event.contactEmail ?? null,
    brand: await emailBrandFor(ctx, org),
  };
}

/** Load the Event details and still-queued recipients for part of a Waitlist opening batch, or `null` when the Event can no longer email its Waitlist. */
export const waitlistOpenBatchData = internalQuery({
  args: {
    eventId: v.id("events"),
    entryIds: v.array(v.id("waitlistEntries")),
    notificationQueuedAt: v.number(),
  },
  handler: async (ctx, { eventId, entryIds, notificationQueuedAt }) => {
    const event = await waitlistOpenEventData(ctx, eventId);

    if (!event) return null;

    const entries = await Promise.all(
      entryIds.map((entryId) => ctx.db.get("waitlistEntries", entryId)),
    );

    const recipients = [];

    for (const entry of entries) {
      if (!entry || !isQueuedAt(entry, notificationQueuedAt)) continue;
      recipients.push({ entryId: entry._id, name: entry.name, email: entry.email });
    }

    return { ...event, recipients };
  },
});

/** Report whether a Waitlist Entry is still queued by the batch or job that set `notificationQueuedAt`. */
function isQueuedAt(entry: Doc<"waitlistEntries">, notificationQueuedAt: number): boolean {
  return entry.notifiedAt === undefined && entry.notificationQueuedAt === notificationQueuedAt;
}

/** Load the Waitlist opening email data for one entry, or `null` when the entry or Event is stale. Only `sendWaitlistOpen` calls it: delete them together. */
export const waitlistOpenData = internalQuery({
  args: { entryId: v.id("waitlistEntries"), notificationQueuedAt: v.number() },
  handler: async (ctx, { entryId, notificationQueuedAt }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry || !isQueuedAt(entry, notificationQueuedAt)) return null;

    const event = await waitlistOpenEventData(ctx, entry.eventId);

    return (
      event && {
        ...event,
        recipientName: entry.name,
        recipientEmail: entry.email,
        notificationQueuedAt,
      }
    );
  },
});

/** Load Checkout, Event (including deleted-Event fallback metadata), and Organisation branding data for a refund email, returning `null` if missing. */
export const checkoutRefundData = internalQuery({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return null;
    const event = await ctx.db.get("events", checkout.eventId);
    const orgId = event?.orgId ?? checkout.deletedEvent?.orgId;
    const org = orgId ? await ctx.db.get("organizations", orgId) : null;

    if (!org) return null;

    return {
      attendeeName: checkout.attendeeName,
      attendeeEmail: checkout.attendeeEmail,
      eventName: event?.name ?? checkout.deletedEvent?.name ?? "Deleted event",
      brand: await emailBrandFor(ctx, org),
      contactEmail: event?.contactEmail ?? checkout.deletedEvent?.contactEmail ?? null,
    };
  },
});
