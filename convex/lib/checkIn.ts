import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export async function setTicketCheckedIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkedIn: boolean,
  membershipId?: Id<"memberships">,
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

    return undefined;
  }

  return ticket.checkedInAt;
}
