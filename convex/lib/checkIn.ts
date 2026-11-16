import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";

export type TicketCheckInState = Doc<"tickets">["checkIn"];

type CheckInRequested = { type: "check-in-requested"; at: number; membershipId: Id<"memberships"> };

type UndoRequested = { type: "undo-requested"; at: number };

export type TicketCheckInEvent = CheckInRequested | UndoRequested;

export type CheckInOutcome =
  | { kind: "checked-in"; checkedInAt: number; membershipId: Id<"memberships"> }
  | { kind: "already-checked-in"; checkedInAt: number };

export type UndoCheckInOutcome =
  | { kind: "undone"; previousCheckedInAt: number }
  | { kind: "not-checked-in" };

export type TicketCheckInTransition = CheckInOutcome | UndoCheckInOutcome;

export type TicketCheckInOptions = {
  notify?: boolean;
  now?: number;
};

export function transitionTicketCheckIn(
  state: TicketCheckInState,
  event: CheckInRequested,
): CheckInOutcome;
export function transitionTicketCheckIn(
  state: TicketCheckInState,
  event: UndoRequested,
): UndoCheckInOutcome;
export function transitionTicketCheckIn(
  state: TicketCheckInState,
  event: TicketCheckInEvent,
): TicketCheckInTransition;
export function transitionTicketCheckIn(
  state: TicketCheckInState,
  event: TicketCheckInEvent,
): TicketCheckInTransition {
  switch (event.type) {
    case "check-in-requested": {
      if (state.kind === "checked-in") {
        return { kind: "already-checked-in", checkedInAt: state.at };
      }

      return { kind: "checked-in", checkedInAt: event.at, membershipId: event.membershipId };
    }

    case "undo-requested": {
      if (state.kind === "not-checked-in") return { kind: "not-checked-in" };

      return { kind: "undone", previousCheckedInAt: state.at };
    }
  }
}

async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkInEvent: CheckInRequested,
  notify: boolean,
): Promise<CheckInOutcome>;
async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkInEvent: UndoRequested,
  notify: boolean,
): Promise<UndoCheckInOutcome>;
async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkInEvent: TicketCheckInEvent,
  notify: boolean,
): Promise<TicketCheckInTransition> {
  const now = checkInEvent.at;
  const transition = transitionTicketCheckIn(ticket.checkIn, checkInEvent);

  switch (transition.kind) {
    case "checked-in": {
      await ctx.db.patch("tickets", ticket._id, {
        checkIn: {
          kind: "checked-in",
          at: transition.checkedInAt,
          by: transition.membershipId,
        },
        updatedAt: now,
      });
      await ctx.db.patch("events", event._id, {
        checkedInCount: event.checkedInCount + 1,
        updatedAt: now,
      });

      if (notify) await notifyCheckIn(ctx, ticket, event, "registration.checked_in");

      return transition;
    }

    case "undone": {
      await ctx.db.patch("tickets", ticket._id, {
        checkIn: { kind: "not-checked-in" },
        updatedAt: now,
      });
      await ctx.db.patch("events", event._id, {
        checkedInCount: Math.max(0, event.checkedInCount - 1),
        updatedAt: now,
      });

      if (notify) await notifyCheckIn(ctx, ticket, event, "registration.check_in_undone");

      return transition;
    }

    case "already-checked-in":
    case "not-checked-in":
      return transition;
  }
}

export async function checkInTicket(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  membershipId: Id<"memberships">,
  options: TicketCheckInOptions = {},
): Promise<CheckInOutcome> {
  if (ticket.restriction) {
    throw new ConvexError(
      ticket.restriction.kind === "void"
        ? "Ticket void: entry is not permitted"
        : "Ticket suspended: payment is disputed",
    );
  }

  return await applyTicketCheckInEvent(
    ctx,
    ticket,
    event,
    { type: "check-in-requested", at: options.now ?? Date.now(), membershipId },
    options.notify ?? true,
  );
}

export async function undoTicketCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  options: TicketCheckInOptions = {},
): Promise<UndoCheckInOutcome> {
  if (ticket.restriction && ticket.checkIn.kind === "checked-in") {
    throw new ConvexError("Cannot undo check-in while this Ticket is suspended or void");
  }

  return await applyTicketCheckInEvent(
    ctx,
    ticket,
    event,
    { type: "undo-requested", at: options.now ?? Date.now() },
    options.notify ?? true,
  );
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
