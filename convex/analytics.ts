import { countRegistrations } from "@/shared/seats";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { v } from "convex/values";
import { getEventWithMembership } from "@/convex/lib/events";
import { readCheckInCounts } from "@/convex/lib/checkInCounts";
import { memberQuery } from "@/convex/lib/functions";
import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";

/** Return Registration count, Check-in count, and attendance rate (0 when empty) for an Event, or `null` if inaccessible. */
export const forEvent = memberQuery({
  permission: "analytics:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const registrations = countRegistrations(await readRegistrationCounts(ctx, event._id));
    const { checkedInCount: checkedIn } = await readCheckInCounts(ctx, event._id);

    return {
      registrations,
      checkedIn,
      attendanceRate: registrations ? checkedIn / registrations : 0,
    };
  },
});

/** Return daily Registration counts for the organisation over the configured registration history window ending on `today`. */
export const dailyRegistrationsForOrg = memberQuery({
  permission: "analytics:read",
  args: { today: v.number() },
  handler: async (ctx, { today }) => {
    const orgId = ctx.org._id;

    const rows = await ctx.db
      .query("registrationDays")
      .withIndex("by_org_and_day", (q) =>
        q
          .eq("orgId", orgId)
          .gt("day", today - REGISTRATION_DAYS_WINDOW * DAY_MS)
          .lte("day", today),
      )
      .take(REGISTRATION_DAYS_WINDOW);

    return rows.map(({ day, count }) => ({ day, count }));
  },
});
