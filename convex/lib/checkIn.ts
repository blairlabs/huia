import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "../notifications/notificationTriggers";

export type TicketCheckInState =
  | { kind: "not-checked-in" }
  | { kind: "checked-in"; checkedInAt: number; checkedInBy: Id<"memberships"> | undefined };

export type TicketCheckInEvent =
  | { kind: "check-in"; at: number; membershipId: Id<"memberships"> | undefined }
  | { kind: "undo"; at: number };

export type TicketCheckInTransition =
  | { kind: "checked-in"; checkedInAt: number; membershipId: Id<"memberships"> }
  | { kind: "undone"; previousCheckedInAt: number }
  | { kind: "already-checked-in"; checkedInAt: number }
  | { kind: "not-checked-in" };

export type TicketCheckInOptions = {
  notify?: boolean;
  now?: number;
};

export function deriveTicketCheckInState(
  ticket: Pick<Doc<"tickets">, "checkedInAt" | "checkedInBy">,
): TicketCheckInState {
  if (ticket.checkedInAt === undefined) return { kind: "not-checked-in" };

  return { kind: "checked-in", checkedInAt: ticket.checkedInAt, checkedInBy: ticket.checkedInBy };
}

export function transitionTicketCheckIn(
  state: TicketCheckInState,
  event: TicketCheckInEvent,
): TicketCheckInTransition {
  switch (event.kind) {
    case "check-in": {
      if (state.kind === "checked-in") {
        return { kind: "already-checked-in", checkedInAt: state.checkedInAt };
      }

      if (event.membershipId === undefined) {
        throw new ConvexError("Membership is required to check in");
      }

      return { kind: "checked-in", checkedInAt: event.at, membershipId: event.membershipId };
    }

    case "undo": {
      if (state.kind === "not-checked-in") return { kind: "not-checked-in" };

      return { kind: "undone", previousCheckedInAt: state.checkedInAt };
    }
  }
}

async function applyTicketCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  transition: TicketCheckInTransition,
  notify: boolean,
  now: number,
): Promise<TicketCheckInTransition> {
  switch (transition.kind) {
    case "checked-in": {
      await ctx.db.patch("tickets", ticket._id, {
        checkedInAt: transition.checkedInAt,
        checkedInBy: transition.membershipId,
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
        checkedInAt: undefined,
        checkedInBy: undefined,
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
  membershipId: Id<"memberships"> | undefined,
  options: TicketCheckInOptions = {},
): Promise<TicketCheckInTransition> {
  const now = options.now ?? Date.now();

  const transition = transitionTicketCheckIn(deriveTicketCheckInState(ticket), {
    kind: "check-in",
    at: now,
    membershipId,
  });

  return await applyTicketCheckIn(ctx, ticket, event, transition, options.notify ?? true, now);
}

export async function undoTicketCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  options: TicketCheckInOptions = {},
): Promise<TicketCheckInTransition> {
  const now = options.now ?? Date.now();

  const transition = transitionTicketCheckIn(deriveTicketCheckInState(ticket), {
    kind: "undo",
    at: now,
  });

  return await applyTicketCheckIn(ctx, ticket, event, transition, options.notify ?? true, now);
}

export async function setTicketCheckedIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  checkedIn: boolean,
  membershipId?: Id<"memberships">,
  notify = true,
  now = Date.now(),
): Promise<number | undefined> {
  const transition = checkedIn
    ? await checkInTicket(ctx, ticket, event, membershipId, { notify, now })
    : await undoTicketCheckIn(ctx, ticket, event, { notify, now });

  if (transition.kind === "checked-in" || transition.kind === "already-checked-in") {
    return transition.checkedInAt;
  }

  return undefined;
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
