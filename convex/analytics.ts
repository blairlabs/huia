import { v } from "convex/values";
import { query } from "@/convex/_generated/server";
import { requireAdmin } from "@/convex/lib/auth";
import { getEventWithMembership } from "@/convex/lib/events";
import { isPublicEventStatus } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";

export const forEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const registrations = event.registeredCount;
    const checkedIn = event.checkedInCount;

    return {
      registrations,
      checkedIn,
      attendanceRate: registrations ? checkedIn / registrations : 0,
    };
  },
});

export const forOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireAdmin(ctx, orgId);

    const { rows: events, truncated: capped } = toCappedList(
      await ctx.db
        .query("events")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .take(CAPPED_LIST_READ_LIMIT),
    );

    let totalRegistrations = 0;
    let totalCheckedIn = 0;

    for (const event of events) {
      totalRegistrations += event.registeredCount;
      totalCheckedIn += event.checkedInCount;
    }

    return {
      events: events.length,
      publicEvents: events.filter((e) => isPublicEventStatus(e.status)).length,
      totalRegistrations,
      totalCheckedIn,
      capped,
    };
  },
});
