import { v } from "convex/values";
import { internalMutation } from "@/convex/_generated/server";
import { scheduleRegistrationNotifications } from "@/convex/notifications/notificationTriggers";

/**
 * Build and schedule the Registration and Payment Notifications for an unlimited Event with its current details and counts; the person, amount and time are the ones recorded at the Registration.
 * A Registration on an unlimited Event queues this rather than reading every count row itself, so concurrent Registrations do not conflict on them.
 * Does nothing when the Event is gone.
 */
export const send = internalMutation({
  args: {
    eventId: v.id("events"),
    person: v.string(),
    amountCents: v.optional(v.number()),
    timestamp: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, ...facts }) => {
    const event = await ctx.db.get("events", eventId);

    if (event) await scheduleRegistrationNotifications(ctx, event, facts);

    return null;
  },
});
