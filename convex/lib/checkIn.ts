import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "../notifications/notificationTriggers";

export async function setTicketCheckedIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkedIn: boolean,
  membershipId?: Id<"memberships">,
  notify = true,
  now = Date.now(),
): Promise<number | undefined> {
  const wasCheckedIn = ticket.checkedInAt !== undefined;

  if (checkedIn && !wasCheckedIn) {
    if (membershipId === undefined) {
      throw new ConvexError("Membership is required to check in");
    }

    await ctx.db.patch("tickets", ticket._id, {
      checkedInAt: now,
      checkedInBy: membershipId,
      updatedAt: now,
    });
    await ctx.db.patch("events", event._id, {
      checkedInCount: event.checkedInCount + 1,
      updatedAt: now,
    });

    if (notify) {
      await notifyCheckIn(ctx, ticket, event, "registration.checked_in");
    }

    return now;
  }

  if (!checkedIn && wasCheckedIn) {
    await ctx.db.patch("tickets", ticket._id, {
      checkedInAt: undefined,
      checkedInBy: undefined,
      updatedAt: now,
    });
    await ctx.db.patch("events", event._id, {
      checkedInCount: Math.max(0, event.checkedInCount - 1),
      updatedAt: now,
    });

    if (notify) {
      await notifyCheckIn(ctx, ticket, event, "registration.check_in_undone");
    }

    return undefined;
  }

  return ticket.checkedInAt;
}

async function notifyCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  kind: "registration.checked_in" | "registration.check_in_undone",
): Promise<void> {
  const [registration, updated] = await Promise.all([
    ctx.db.get("registrations", ticket.registrationId),
    ctx.db.get("events", event._id),
  ]);

  if (!registration || !updated) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind,
    event: updated,
    person: registration.attendeeName,
    url: eventDashboardUrl(event._id, "participants"),
  });
}
