import { v } from "convex/values";
import { internalMutation } from "@/convex/_generated/server";
import { readCheckInCounts, sessionCheckedInCount } from "@/convex/lib/checkInCounts";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";

/**
 * Build and schedule a Check-in or undo Notification with the Event's current Check-in counts; every other fact is the one recorded at the Check-in.
 * A Check-in queues this rather than reading the count shards itself, so concurrent Check-ins do not conflict on them.
 * Does nothing when the Event is gone. `sessionName` is set for an Event with several Check-in sessions.
 */
export const send = internalMutation({
  args: {
    eventId: v.id("events"),
    person: v.string(),
    sessionId: v.string(),
    sessionName: v.optional(v.string()),
    kind: v.union(v.literal("registration.checked_in"), v.literal("registration.check_in_undone")),
    timestamp: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, person, sessionId, sessionName, kind, timestamp }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) return null;

    const counts = await readCheckInCounts(ctx, event._id);

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind,
      event,
      person,
      checkedInCount: counts.checkedInCount,
      checkInSession: sessionName
        ? { name: sessionName, checkedInCount: sessionCheckedInCount(counts, sessionId) }
        : undefined,
      url: eventDashboardUrl(event._id, "participants"),
      timestamp,
    });

    return null;
  },
});
