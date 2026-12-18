import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import {
  findCheckInSession,
  getActiveCheckInSession,
  hasAnyTicketCheckIn,
  isCheckInSessionDeleting,
  isMultiSessionEvent,
  isTicketCheckedInForSession,
  ticketCheckInForSession,
  type CheckInSession,
} from "@/shared/check-in-sessions";

/** Stored map of a Ticket's Check-ins keyed by Check-in session ID. */
export type TicketCheckIns = Doc<"tickets">["checkIns"];

type CheckInRequested = {
  type: "check-in-requested";
  sessionId: string;
  at: number;
  membershipId: Id<"memberships">;
};

type UndoRequested = {
  type: "undo-requested";
  sessionId: string;
  at: number;
};

/** Input event for `transitionTicketCheckIn` requesting a Check-in or an undo for one Check-in session. */
export type TicketCheckInEvent = CheckInRequested | UndoRequested;

/** Result of a Check-in transition, distinguishing a newly recorded Check-in from an already-checked-in no-op. */
export type CheckInOutcome =
  | {
      kind: "checked-in";
      sessionId: string;
      checkedInAt: number;
      membershipId: Id<"memberships">;
      nextCheckIns: TicketCheckIns;
      becameUniqueAttendee: boolean;
    }
  | { kind: "already-checked-in"; sessionId: string; checkedInAt: number };

/** Result of an undo-Check-in transition, distinguishing a removed Check-in from a not-checked-in no-op. */
export type UndoCheckInOutcome =
  | {
      kind: "undone";
      sessionId: string;
      previousCheckedInAt: number;
      nextCheckIns: TicketCheckIns;
      lostLastCheckIn: boolean;
    }
  | { kind: "not-checked-in"; sessionId: string };

/** Union of Check-in and undo-Check-in transition outcomes returned by `transitionTicketCheckIn`. */
export type TicketCheckInTransition = CheckInOutcome | UndoCheckInOutcome;

/** `CheckInOutcome` enriched with the resolved Check-in session's name and whether the Event has multiple sessions. */
export type TicketCheckInResult = CheckInOutcome & {
  sessionName: string;
  isMultiSession: boolean;
};

/** `UndoCheckInOutcome` enriched with the resolved Check-in session's name and whether the Event has multiple sessions. */
export type UndoTicketCheckInResult = UndoCheckInOutcome & {
  sessionName: string;
  isMultiSession: boolean;
};

/** Optional overrides for Check-in mutations: target `sessionId` (defaults to active session), `notify` (defaults to `true`), and `now` in Unix milliseconds. */
export type TicketCheckInOptions = {
  sessionId?: string;
  notify?: boolean;
  now?: number;
};

/** Purely computes the next `checkIns` map and Event unique-attendee change for a Check-in or undo event without writing to the database. */
export function transitionTicketCheckIn(
  checkIns: TicketCheckIns,
  event: CheckInRequested,
): CheckInOutcome;
export function transitionTicketCheckIn(
  checkIns: TicketCheckIns,
  event: UndoRequested,
): UndoCheckInOutcome;
export function transitionTicketCheckIn(
  checkIns: TicketCheckIns,
  event: TicketCheckInEvent,
): TicketCheckInTransition;
export function transitionTicketCheckIn(
  checkIns: TicketCheckIns,
  event: TicketCheckInEvent,
): TicketCheckInTransition {
  const existing = ticketCheckInForSession(checkIns, event.sessionId);

  switch (event.type) {
    case "check-in-requested": {
      if (existing) {
        return { kind: "already-checked-in", sessionId: event.sessionId, checkedInAt: existing.at };
      }

      const becameUniqueAttendee = !hasAnyTicketCheckIn(checkIns);

      return {
        kind: "checked-in",
        sessionId: event.sessionId,
        checkedInAt: event.at,
        membershipId: event.membershipId,
        nextCheckIns: {
          ...checkIns,
          [event.sessionId]: { at: event.at, by: event.membershipId },
        },
        becameUniqueAttendee,
      };
    }

    case "undo-requested": {
      if (!existing) return { kind: "not-checked-in", sessionId: event.sessionId };

      const nextCheckIns: TicketCheckIns = { ...checkIns };
      delete nextCheckIns[event.sessionId];

      return {
        kind: "undone",
        sessionId: event.sessionId,
        previousCheckedInAt: existing.at,
        nextCheckIns,
        lostLastCheckIn: !hasAnyTicketCheckIn(nextCheckIns),
      };
    }
  }
}

function resolveSession(event: Doc<"events">, sessionId?: string): CheckInSession {
  const session =
    sessionId === undefined
      ? getActiveCheckInSession(event)
      : findCheckInSession(event.checkInSessions, sessionId);

  if (!session) throw new ConvexError("Check-in session not found");

  if (isCheckInSessionDeleting(session)) {
    throw new ConvexError("This check-in session is being deleted");
  }

  return session;
}

function updateSessionCheckInCount(
  sessions: readonly CheckInSession[],
  sessionId: string,
  delta: number,
): CheckInSession[] {
  return sessions.map((session) =>
    session.id === sessionId
      ? { ...session, checkedInCount: Math.max(0, session.checkedInCount + delta) }
      : session,
  );
}

async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  session: CheckInSession,
  checkInEvent: CheckInRequested,
  notify: boolean,
): Promise<TicketCheckInResult>;
async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  session: CheckInSession,
  checkInEvent: UndoRequested,
  notify: boolean,
): Promise<UndoTicketCheckInResult>;
async function applyTicketCheckInEvent(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  session: CheckInSession,
  checkInEvent: TicketCheckInEvent,
  notify: boolean,
): Promise<TicketCheckInResult | UndoTicketCheckInResult> {
  const now = checkInEvent.at;
  const transition = transitionTicketCheckIn(ticket.checkIns, checkInEvent);
  const multiSession = isMultiSessionEvent(event);

  switch (transition.kind) {
    case "checked-in": {
      await ctx.db.patch("tickets", ticket._id, {
        checkIns: transition.nextCheckIns,
        hasCheckIn: true,
        updatedAt: now,
      });
      await ctx.db.patch("events", event._id, {
        checkedInCount: transition.becameUniqueAttendee
          ? event.checkedInCount + 1
          : event.checkedInCount,
        checkInSessions: updateSessionCheckInCount(event.checkInSessions, session.id, 1),
        updatedAt: now,
      });

      if (notify) await notifyCheckIn(ctx, ticket, event, session.id, "registration.checked_in");

      return { ...transition, sessionName: session.name, isMultiSession: multiSession };
    }

    case "undone": {
      await ctx.db.patch("tickets", ticket._id, {
        checkIns: transition.nextCheckIns,
        hasCheckIn: !transition.lostLastCheckIn,
        updatedAt: now,
      });
      await ctx.db.patch("events", event._id, {
        checkedInCount: transition.lostLastCheckIn
          ? Math.max(0, event.checkedInCount - 1)
          : event.checkedInCount,
        checkInSessions: updateSessionCheckInCount(event.checkInSessions, session.id, -1),
        updatedAt: now,
      });

      if (notify) {
        await notifyCheckIn(ctx, ticket, event, session.id, "registration.check_in_undone");
      }

      return { ...transition, sessionName: session.name, isMultiSession: multiSession };
    }

    case "already-checked-in":
    case "not-checked-in":
      return { ...transition, sessionName: session.name, isMultiSession: multiSession };
  }
}

/**
 * Checks a non-restricted Ticket into the resolved Check-in session, updating Ticket and Event Check-in counts.
 * Schedules a Notification unless `options.notify` is `false` or the Ticket was already checked in for that session.
 */
export async function checkInTicket(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  membershipId: Id<"memberships">,
  options: TicketCheckInOptions = {},
): Promise<TicketCheckInResult> {
  if (ticket.restriction) {
    throw new ConvexError(
      ticket.restriction.kind === "void"
        ? "Ticket void: entry is not permitted"
        : "Ticket suspended: payment is disputed",
    );
  }

  const session = resolveSession(event, options.sessionId);

  return await applyTicketCheckInEvent(
    ctx,
    ticket,
    event,
    session,
    {
      type: "check-in-requested",
      sessionId: session.id,
      at: options.now ?? Date.now(),
      membershipId,
    },
    options.notify ?? true,
  );
}

/**
 * Undoes a Ticket's Check-in for the resolved Check-in session, rejecting restricted Tickets checked into that session.
 * Updates Ticket and Event Check-in counts and schedules a Notification unless `options.notify` is `false` or no Check-in existed.
 */
export async function undoTicketCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  options: TicketCheckInOptions = {},
): Promise<UndoTicketCheckInResult> {
  const session = resolveSession(event, options.sessionId);

  if (ticket.restriction && isTicketCheckedInForSession(ticket.checkIns, session.id)) {
    throw new ConvexError("Cannot undo check-in while this ticket is suspended or void");
  }

  return await applyTicketCheckInEvent(
    ctx,
    ticket,
    event,
    session,
    { type: "undo-requested", sessionId: session.id, at: options.now ?? Date.now() },
    options.notify ?? true,
  );
}

async function notifyCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  sessionId: string,
  kind: "registration.checked_in" | "registration.check_in_undone",
): Promise<void> {
  const [registration, updated] = await Promise.all([
    ctx.db.get("registrations", ticket.registrationId),
    ctx.db.get("events", event._id),
  ]);

  if (!registration || !updated) return;

  const session = isMultiSessionEvent(updated)
    ? findCheckInSession(updated.checkInSessions, sessionId)
    : undefined;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind,
    event: updated,
    person: registration.attendeeName,
    checkInSession: session
      ? { name: session.name, checkedInCount: session.checkedInCount }
      : undefined,
    url: eventDashboardUrl(event._id, "participants"),
  });
}
