import * as Data from "effect/Data";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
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
} from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { casesHandled } from "@/shared/defects";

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

/** Failure returned when the requested Check-in session does not exist or is being deleted. */
export class CheckInSessionUnavailableError extends Data.TaggedError(
  "CheckInSessionUnavailableError",
)<{
  readonly operation: "checkInTicket" | "undoTicketCheckIn";
  readonly reason: "SessionNotFound" | "SessionDeleting";
  readonly eventId: Id<"events">;
  readonly sessionId: string;
  readonly message: string;
}> {}

/** Failure returned when a void or suspended Ticket is checked in, or its Check-in for the session is undone. */
export class TicketRestrictedError extends Data.TaggedError("TicketRestrictedError")<{
  readonly operation: "checkInTicket" | "undoTicketCheckIn";
  readonly reason: "TicketVoid" | "TicketSuspended";
  readonly ticketId: Id<"tickets">;
  readonly message: string;
}> {}

/** Typed failures returned by `checkInTicket` and `undoTicketCheckIn`. */
export type TicketCheckInError = CheckInSessionUnavailableError | TicketRestrictedError;

function restrictedCheckInMessage(error: TicketRestrictedError): string {
  if (error.operation === "undoTicketCheckIn") {
    return "Cannot undo check-in while this ticket is suspended or void";
  }

  switch (error.reason) {
    case "TicketVoid":
      return "Ticket void: entry is not permitted";
    case "TicketSuspended":
      return "Ticket suspended: payment is disputed. Entry is not permitted until an admin restores the ticket.";
    default:
      return casesHandled(error.reason, "Unknown restricted ticket reason");
  }
}

function unavailableSessionMessage(error: CheckInSessionUnavailableError): string {
  switch (error.reason) {
    case "SessionNotFound":
      return "Check-in session not found. Choose another session.";
    case "SessionDeleting":
      return "This check-in session is being deleted. Choose another session.";
    default:
      return casesHandled(error.reason, "Unknown unavailable check-in session reason");
  }
}

/** Translate a refused Check-in or undo into the message shown to the Admin or Helper. */
export function ticketCheckInRefusalMessage(error: TicketCheckInError): string {
  return Match.valueTags(error, {
    CheckInSessionUnavailableError: unavailableSessionMessage,
    TicketRestrictedError: restrictedCheckInMessage,
  });
}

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

    default:
      return casesHandled(event);
  }
}

function resolveSession(
  event: Doc<"events">,
  operation: CheckInSessionUnavailableError["operation"],
  sessionId?: string,
): Result.Result<CheckInSession, CheckInSessionUnavailableError> {
  if (sessionId === undefined)
    return usableSession(event, operation, getActiveCheckInSession(event));

  const session = findCheckInSession(event.checkInSessions, sessionId);

  if (!session) {
    return Result.fail(
      new CheckInSessionUnavailableError({
        operation,
        reason: "SessionNotFound",
        eventId: event._id,
        sessionId,
        message: `The Check-in session ${sessionId} does not exist on this Event.`,
      }),
    );
  }

  return usableSession(event, operation, session);
}

function usableSession(
  event: Doc<"events">,
  operation: CheckInSessionUnavailableError["operation"],
  session: CheckInSession,
): Result.Result<CheckInSession, CheckInSessionUnavailableError> {
  if (!isCheckInSessionDeleting(session)) return Result.succeed(session);

  return Result.fail(
    new CheckInSessionUnavailableError({
      operation,
      reason: "SessionDeleting",
      eventId: event._id,
      sessionId: session.id,
      message: `The Check-in session ${session.id} is being deleted.`,
    }),
  );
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
    default:
      return casesHandled(transition);
  }
}

function restrictedTicket(
  ticket: Doc<"tickets">,
  restriction: NonNullable<Doc<"tickets">["restriction"]>,
  operation: TicketRestrictedError["operation"],
): Result.Result<never, TicketRestrictedError> {
  const voided = restriction.kind === "void";

  return Result.fail(
    new TicketRestrictedError({
      operation,
      reason: voided ? "TicketVoid" : "TicketSuspended",
      ticketId: ticket._id,
      message: voided
        ? `The Ticket ${ticket._id} is void, so its Check-in cannot change. A void Ticket cannot be checked in or restored.`
        : `The Ticket ${ticket._id} is suspended, so its Check-in cannot change.`,
    }),
  );
}

/**
 * Checks a non-restricted Ticket into the resolved Check-in session, updating Ticket and Event Check-in counts.
 * Schedules a Notification unless `options.notify` is `false` or the Ticket was already checked in for that session.
 *
 * @returns `TicketRestrictedError` when the Ticket is void or suspended, or `CheckInSessionUnavailableError` when the session does not exist or is being deleted. Nothing is written on failure.
 */
export async function checkInTicket(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  membershipId: Id<"memberships">,
  options: TicketCheckInOptions = {},
): Promise<Result.Result<TicketCheckInResult, TicketCheckInError>> {
  if (ticket.restriction) return restrictedTicket(ticket, ticket.restriction, "checkInTicket");

  const session = resolveSession(event, "checkInTicket", options.sessionId);

  if (Result.isFailure(session)) return Result.fail(session.failure);

  return Result.succeed(
    await applyTicketCheckInEvent(
      ctx,
      ticket,
      event,
      session.success,
      {
        type: "check-in-requested",
        sessionId: session.success.id,
        at: options.now ?? Date.now(),
        membershipId,
      },
      options.notify ?? true,
    ),
  );
}

/**
 * Undoes a Ticket's Check-in for the resolved Check-in session.
 * Updates Ticket and Event Check-in counts and schedules a Notification unless `options.notify` is `false` or no Check-in existed.
 *
 * @returns `CheckInSessionUnavailableError` when the session does not exist or is being deleted, or `TicketRestrictedError` when a void or suspended Ticket is checked into that session. Nothing is written on failure.
 */
export async function undoTicketCheckIn(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  options: TicketCheckInOptions = {},
): Promise<Result.Result<UndoTicketCheckInResult, TicketCheckInError>> {
  const session = resolveSession(event, "undoTicketCheckIn", options.sessionId);

  if (Result.isFailure(session)) return Result.fail(session.failure);

  if (ticket.restriction && isTicketCheckedInForSession(ticket.checkIns, session.success.id)) {
    return restrictedTicket(ticket, ticket.restriction, "undoTicketCheckIn");
  }

  return Result.succeed(
    await applyTicketCheckInEvent(
      ctx,
      ticket,
      event,
      session.success,
      { type: "undo-requested", sessionId: session.success.id, at: options.now ?? Date.now() },
      options.notify ?? true,
    ),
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
