import { ConvexError, v } from "convex/values";
import { paginator } from "convex-helpers/server/pagination";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { requireEventWithMembership } from "@/convex/lib/events";
import { memberMutation, zMemberMutation } from "@/convex/lib/functions";
import { reorderMismatchMessage } from "@/convex/lib/reorder";
import {
  countCheckIns,
  forgetCheckInSessionCounts,
  readCheckInCounts,
  sessionCheckedInCount,
} from "@/convex/lib/checkInCounts";
import type { TicketCheckInCountChange } from "@/convex/lib/checkInCounts";
import { validationError } from "@/convex/lib/zodMutations";
import schema from "@/convex/schema";
import {
  CHECK_IN_SESSION_LIMIT_MESSAGE,
  createCheckInSessionArgs,
  renameCheckInSessionArgs,
  createCheckInSessionId,
  findCheckInSession,
  hasAnyTicketCheckIn,
  hasDuplicateCheckInSessionName,
  isCheckInSessionDeleting,
  liveCheckInSessions,
  nextDefaultCheckInSessionName,
} from "@/shared/check-in-sessions";
import { MAX_CHECK_IN_SESSIONS } from "@/shared/limits";

const SESSION_PURGE_BATCH = 200;

const SESSION_NOT_FOUND_MESSAGE =
  "Check-in session not found. Reload the page to see the current sessions.";

const DUPLICATE_SESSION_NAME_MESSAGE =
  "A check-in session with this name already exists. Choose a different name.";

async function requireEventSessionsEditable(
  ctx: MutationCtx & Pick<MemberContext, "can" | "org">,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await requireEventWithMembership(ctx, eventId);

  if (event.deletingAt !== undefined) {
    throw new ConvexError("An event being deleted can't be edited. Choose another event.");
  }

  return event;
}

/** Remove one page of Tickets' Check-ins for `sessionId`, count the change, and return how many the page removed and where the next page starts. */
async function purgeSessionBatch(
  ctx: MutationCtx,
  eventId: Id<"events">,
  sessionId: string,
  cursor: string | null,
  now: number,
): Promise<{ sessionRemoved: number; isDone: boolean; continueCursor: string }> {
  const page = await paginator(ctx.db, schema)
    .query("tickets")
    .withIndex("by_event_and_has_check_in", (q) => q.eq("eventId", eventId).eq("hasCheckIn", true))
    .paginate({ numItems: SESSION_PURGE_BATCH, cursor });

  const removed: TicketCheckInCountChange[] = [];

  for (const ticket of page.page) {
    if (!Object.hasOwn(ticket.checkIns, sessionId)) continue;

    const nextCheckIns = { ...ticket.checkIns };
    delete nextCheckIns[sessionId];
    const stillHasCheckIn = hasAnyTicketCheckIn(nextCheckIns);

    await ctx.db.patch("tickets", ticket._id, {
      checkIns: nextCheckIns,
      hasCheckIn: stillHasCheckIn,
      updatedAt: now,
    });

    removed.push({
      ticketId: ticket._id,
      attendees: stillHasCheckIn ? 0 : -1,
      sessions: { [sessionId]: -1 },
    });
  }

  await countCheckIns(ctx, eventId, removed);

  return {
    sessionRemoved: removed.length,
    isDone: page.isDone,
    continueCursor: page.continueCursor,
  };
}

/** Return `session` with a new name, keeping the Check-in count it may hold from before counts moved to `eventCheckInCounts`. */
function renamedSession(
  session: Doc<"events">["checkInSessions"][number],
  name: string,
): Doc<"events">["checkInSessions"][number] {
  return { ...session, name };
}

function markSessionDeleting(
  sessions: Doc<"events">["checkInSessions"],
  sessionId: string,
  deletingAt: number,
): Doc<"events">["checkInSessions"] {
  return sessions.map((session) =>
    session.id === sessionId
      ? { ...session, deletingAt: session.deletingAt ?? deletingAt }
      : session,
  );
}

/** Appends a new Check-in session to an editable Event (up to `MAX_CHECK_IN_SESSIONS`) with a unique name and returns its ID. */
export const create = zMemberMutation({
  permission: "events:manage",
  audit: { action: "Created check-in session", table: "events" },
  args: createCheckInSessionArgs,
  handler: async (ctx, { eventId, name }) => {
    const event = await requireEventSessionsEditable(ctx, eventId);

    if (event.checkInSessions.length >= MAX_CHECK_IN_SESSIONS) {
      throw new ConvexError(CHECK_IN_SESSION_LIMIT_MESSAGE);
    }

    const sessionName = name ?? nextDefaultCheckInSessionName(event.checkInSessions);

    if (hasDuplicateCheckInSessionName(event.checkInSessions, sessionName)) {
      throw validationError(["name"], DUPLICATE_SESSION_NAME_MESSAGE);
    }

    const session = { id: createCheckInSessionId(), name: sessionName };

    await ctx.db.patch("events", eventId, {
      checkInSessions: [...event.checkInSessions, session],
      updatedAt: Date.now(),
    });

    return session.id;
  },
});

/** Renames a non-deleting Check-in session on an editable Event after checking name uniqueness. */
export const rename = zMemberMutation({
  permission: "events:manage",
  audit: { action: "Renamed check-in session", table: "events" },
  args: renameCheckInSessionArgs,
  handler: async (ctx, { eventId, sessionId, name }) => {
    const event = await requireEventSessionsEditable(ctx, eventId);
    const session = findCheckInSession(event.checkInSessions, sessionId);

    if (!session) throw new ConvexError(SESSION_NOT_FOUND_MESSAGE);

    if (isCheckInSessionDeleting(session)) {
      throw new ConvexError("This check-in session is being deleted. Choose another session.");
    }

    if (hasDuplicateCheckInSessionName(event.checkInSessions, name, sessionId)) {
      throw validationError(["name"], DUPLICATE_SESSION_NAME_MESSAGE);
    }

    if (session.name === name) return;

    await ctx.db.patch("events", eventId, {
      checkInSessions: event.checkInSessions.map((entry) =>
        entry.id === sessionId ? renamedSession(entry, name) : entry,
      ),
      updatedAt: Date.now(),
    });
  },
});

/** Reorders all Check-in sessions on an editable Event once no session deletion is in progress. */
export const reorder = memberMutation({
  permission: "events:manage",
  audit: { action: "Reordered check-in sessions", table: "events" },
  args: { eventId: v.id("events"), sessionIds: v.array(v.string()) },
  handler: async (ctx, { eventId, sessionIds }) => {
    const event = await requireEventSessionsEditable(ctx, eventId);

    if (event.checkInSessions.some(isCheckInSessionDeleting)) {
      throw new ConvexError("Wait for session deletion to finish before reordering");
    }

    const currentIds = event.checkInSessions.map((session) => session.id);

    const mismatch = reorderMismatchMessage(
      "sessionIds",
      "check-in session",
      sessionIds,
      currentIds,
    );

    if (mismatch) throw new ConvexError(mismatch);

    if (sessionIds.every((id, index) => id === currentIds[index])) return;

    const byId = new Map(event.checkInSessions.map((session) => [session.id, session]));

    const reordered = sessionIds
      .map((id) => byId.get(id))
      .filter((session) => session !== undefined);

    await ctx.db.patch("events", eventId, {
      checkInSessions: reordered,
      updatedAt: Date.now(),
    });
  },
});

/** Switches an editable Event's Event-wide active Check-in session to a non-deleting session. */
export const setActive = memberMutation({
  permission: "events:manage",
  audit: { action: "Switched active check-in session", table: "events" },
  args: { eventId: v.id("events"), sessionId: v.string() },
  handler: async (ctx, { eventId, sessionId }) => {
    const event = await requireEventSessionsEditable(ctx, eventId);
    const session = findCheckInSession(event.checkInSessions, sessionId);

    if (!session) throw new ConvexError(SESSION_NOT_FOUND_MESSAGE);

    if (isCheckInSessionDeleting(session)) {
      throw new ConvexError("This check-in session is being deleted. Choose another session.");
    }

    if (event.activeCheckInSessionId === sessionId) return;

    await ctx.db.patch("events", eventId, {
      activeCheckInSessionId: sessionId,
      updatedAt: Date.now(),
    });
  },
});

/** Deletes a Check-in session from an editable Event when another live session remains and `expectedCheckedInCount` matches, switching the active session if needed and purging Ticket Check-ins in batches. */
export const remove = memberMutation({
  permission: "events:manage",
  audit: { action: "Deleted check-in session", table: "events" },
  args: {
    eventId: v.id("events"),
    sessionId: v.string(),
    expectedCheckedInCount: v.number(),
  },
  handler: async (ctx, { eventId, sessionId, expectedCheckedInCount }) => {
    const event = await requireEventSessionsEditable(ctx, eventId);
    const target = findCheckInSession(event.checkInSessions, sessionId);

    if (!target) throw new ConvexError(SESSION_NOT_FOUND_MESSAGE);

    if (isCheckInSessionDeleting(target)) {
      throw new ConvexError(
        "This check-in session is already being deleted. Reload the page to see the current sessions.",
      );
    }

    const liveSessions = liveCheckInSessions(event.checkInSessions);

    if (liveSessions.length <= 1) {
      throw new ConvexError("Cannot delete the only check-in session. Add another session first.");
    }

    const targetCount = sessionCheckedInCount(await readCheckInCounts(ctx, event._id), sessionId);

    if (targetCount !== expectedCheckedInCount) {
      throw new ConvexError(
        `Check-in count changed (${targetCount} recorded). Confirm again to delete this session.`,
      );
    }

    const firstRemaining = liveSessions.find((session) => session.id !== sessionId);

    if (!firstRemaining)
      throw new ConvexError("Cannot delete the only check-in session. Add another session first.");

    const activeCheckInSessionId =
      event.activeCheckInSessionId === sessionId ? firstRemaining.id : event.activeCheckInSessionId;

    const now = Date.now();
    let nextSessions = event.checkInSessions.filter((session) => session.id !== sessionId);

    if (targetCount > 0) {
      const batch = await purgeSessionBatch(ctx, eventId, sessionId, null, now);
      const done = batch.isDone || targetCount - batch.sessionRemoved <= 0;

      if (!done) {
        nextSessions = markSessionDeleting(event.checkInSessions, sessionId, now);

        await ctx.scheduler.runAfter(0, internal.events.checkInSessions.purgeDeletedSessionBatch, {
          eventId,
          sessionId,
          cursor: batch.continueCursor,
        });
      }
    }

    if (!nextSessions.some((session) => session.id === sessionId)) {
      await forgetCheckInSessionCounts(ctx, eventId, sessionId);
    }

    await ctx.db.patch("events", eventId, {
      checkInSessions: nextSessions,
      activeCheckInSessionId,
      updatedAt: now,
    });
  },
});

/** Internal mutation that removes one batch of Ticket Check-ins for a deleting Check-in session, updates counts, and reschedules itself until complete. */
export const purgeDeletedSessionBatch = internalMutation({
  args: {
    eventId: v.id("events"),
    sessionId: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, sessionId, cursor }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event || event.deletingAt !== undefined) return null;

    const target = findCheckInSession(event.checkInSessions, sessionId);

    if (!target || !isCheckInSessionDeleting(target)) return null;

    const now = Date.now();
    const batch = await purgeSessionBatch(ctx, eventId, sessionId, cursor, now);

    const done =
      batch.isDone ||
      sessionCheckedInCount(await readCheckInCounts(ctx, event._id), sessionId) <= 0;

    if (!done) {
      await ctx.scheduler.runAfter(0, internal.events.checkInSessions.purgeDeletedSessionBatch, {
        eventId,
        sessionId,
        cursor: batch.continueCursor,
      });

      return null;
    }

    await forgetCheckInSessionCounts(ctx, eventId, sessionId);
    await ctx.db.patch("events", eventId, {
      checkInSessions: event.checkInSessions.filter((session) => session.id !== sessionId),
      updatedAt: now,
    });

    return null;
  },
});
