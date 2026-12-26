import { v } from "convex/values";
import { internalMutation } from "@/convex/_generated/server";
import { readCheckInCounts, sessionCheckedInCount } from "@/convex/lib/checkInCounts";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { findCheckInSession, isMultiSessionEvent } from "@/shared/check-in-sessions";

/**
 * Build and schedule a Check-in or undo Notification with the Event's current Check-in counts.
 * A Check-in queues this rather than reading the count shards itself, so concurrent Check-ins do not conflict on them.
 * Does nothing when the Registration or Event is gone.
 */
export const send = internalMutation({
  args: {
    eventId: v.id("events"),
    registrationId: v.id("registrations"),
    sessionId: v.string(),
    kind: v.union(v.literal("registration.checked_in"), v.literal("registration.check_in_undone")),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, registrationId, sessionId, kind }) => {
    const [registration, event] = await Promise.all([
      ctx.db.get("registrations", registrationId),
      ctx.db.get("events", eventId),
    ]);

    if (!registration || !event) return null;

    const counts = await readCheckInCounts(ctx, event._id);

    const session = isMultiSessionEvent(event)
      ? findCheckInSession(event.checkInSessions, sessionId)
      : undefined;

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind,
      event,
      person: registration.attendeeName,
      checkedInCount: counts.checkedInCount,
      checkInSession: session
        ? { name: session.name, checkedInCount: sessionCheckedInCount(counts, session.id) }
        : undefined,
      url: eventDashboardUrl(event._id, "participants"),
    });

    return null;
  },
});
