import { countRegistrations } from "@/shared/seats";
import { v } from "convex/values";
import { requireAdmin } from "@/convex/lib/auth";
import { getEventWithMembership } from "@/convex/lib/events";
import { adminQuery } from "@/convex/lib/functions";
import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";

export const forEvent = adminQuery({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const registrations = countRegistrations(event);
    const checkedIn = event.checkedInCount;

    return {
      registrations,
      checkedIn,
      attendanceRate: registrations ? checkedIn / registrations : 0,
    };
  },
});

export const dailyRegistrationsForOrg = adminQuery({
  args: { orgId: v.id("organizations"), today: v.number() },
  handler: async (ctx, { orgId, today }) => {
    await requireAdmin(ctx, orgId);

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
