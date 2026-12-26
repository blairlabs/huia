import { countRegistrations } from "@/shared/seats";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { v } from "convex/values";
import { getEventWithMembership } from "@/convex/lib/events";
import { readCheckInCounts } from "@/convex/lib/checkInCounts";
import { memberQuery } from "@/convex/lib/functions";
import { REGISTRATION_DAY_SHARDS } from "@/convex/lib/registrationDays";
import { REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";

/** Days with counts there can be after the Organisation's today, which moves back up to two days when its time zone changes to one across the date line. */
const DAYS_AHEAD = 2;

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

/**
 * Return the Organisation's daily Registration counts for its latest days that have any, newest first and enough to cover the registration history window. It sums each day's rows: one per shard, plus one unsharded row written before the rollup was sharded.
 *
 * It needs no `today`, so the dashboard can ask before it knows the Organisation's time zone. Pages opened before a deploy still send one.
 */
export const dailyRegistrationsForOrg = memberQuery({
  permission: "analytics:read",
  args: { today: v.optional(v.number()) },
  handler: async (ctx) => {
    const days = REGISTRATION_DAYS_WINDOW + DAYS_AHEAD;

    const rows = await ctx.db
      .query("registrationDays")
      .withIndex("by_org_and_day_and_shard", (q) => q.eq("orgId", ctx.org._id))
      .order("desc")
      .take(days * (REGISTRATION_DAY_SHARDS + 1));

    const counts = new Map<number, number>();

    for (const { day, count } of rows) counts.set(day, (counts.get(day) ?? 0) + count);

    return [...counts].slice(0, days).map(([day, count]) => ({ day, count }));
  },
});
