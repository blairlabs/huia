import { countRegistrations } from "@/shared/seats";
import { v } from "convex/values";
import { assertOrgOwnership, getEventWithMembership } from "@/convex/lib/events";
import { memberQuery } from "@/convex/lib/functions";
import { DAY_MS, REGISTRATION_DAYS_WINDOW } from "@/shared/registration-days";
import { REVENUE_CHECKOUT_READ_LIMIT } from "@/shared/limits";

export const forEvent = memberQuery({
  permission: "analytics:read",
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

export const revenueForEvent = memberQuery({
  permission: "analytics:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const completed = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status_and_expiry", (q) =>
        q.eq("eventId", eventId).eq("status", "completed"),
      )
      .take(REVENUE_CHECKOUT_READ_LIMIT + 1);

    const counted = completed.slice(0, REVENUE_CHECKOUT_READ_LIMIT);

    return {
      paidCents: counted.reduce((sum, checkout) => sum + checkout.amountCents, 0),
      discountCents: counted.reduce((sum, checkout) => sum + checkout.discountCents, 0),
      capped: completed.length > REVENUE_CHECKOUT_READ_LIMIT,
    };
  },
});

export const dailyRegistrationsForOrg = memberQuery({
  permission: "analytics:read",
  args: { orgId: v.id("organizations"), today: v.number() },
  handler: async (ctx, { orgId, today }) => {
    assertOrgOwnership(ctx, orgId);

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
