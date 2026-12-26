import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

/**
 * Number of `eventCheckInCounts` rows one Event's Check-in counts are split across.
 * Every Check-in writes a count, so a single row per Event made concurrent scanners at one door conflict and fail.
 */
export const CHECK_IN_COUNT_SHARDS = 16;

/** Return the `eventCheckInCounts` shard a Ticket counts in: a 32-bit FNV-1a hash of its id, so undoing a Check-in changes the row the Check-in changed. */
export function checkInCountShard(ticketId: Id<"tickets">): number {
  let hash = 0x81_1c_9d_c5;

  for (let index = 0; index < ticketId.length; index += 1) {
    hash ^= ticketId.charCodeAt(index);
    hash = Math.imul(hash, 0x01_00_01_93);
  }

  return (hash >>> 0) % CHECK_IN_COUNT_SHARDS;
}

/** One Ticket's change to its Event's Check-in counts: `attendees` for the Event-wide unique count and `sessions` per Check-in session ID. */
export type TicketCheckInCountChange = {
  ticketId: Id<"tickets">;
  attendees: number;
  sessions: Readonly<Record<string, number>>;
};

/** Event-wide unique Check-in count and each Check-in session's count, keyed by session ID. */
export type CheckInCounts = {
  checkedInCount: number;
  sessionCheckedInCounts: Record<string, number>;
};

type ShardChange = { attendees: number; sessions: Map<string, number> };

/**
 * Add each Ticket's Check-in count change to its shard of the Event's `eventCheckInCounts` rows.
 * Writes only the shards the Tickets hash to and never the Event document, so concurrent Check-ins of different Tickets rarely conflict.
 */
export async function countCheckIns(
  ctx: MutationCtx,
  eventId: Id<"events">,
  changes: ReadonlyArray<TicketCheckInCountChange>,
): Promise<void> {
  const byShard = new Map<number, ShardChange>();

  for (const change of changes) {
    const shard = checkInCountShard(change.ticketId);
    const entry = byShard.get(shard) ?? { attendees: 0, sessions: new Map<string, number>() };

    entry.attendees += change.attendees;

    for (const [sessionId, delta] of Object.entries(change.sessions)) {
      entry.sessions.set(sessionId, (entry.sessions.get(sessionId) ?? 0) + delta);
    }

    byShard.set(shard, entry);
  }

  for (const [shard, change] of byShard) {
    if (change.attendees === 0 && [...change.sessions.values()].every((delta) => delta === 0)) {
      continue;
    }

    const row = await ctx.db
      .query("eventCheckInCounts")
      .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId).eq("shard", shard))
      .unique();

    const sessionCheckedInCounts = { ...row?.sessionCheckedInCounts };

    for (const [sessionId, delta] of change.sessions) {
      const next = (sessionCheckedInCounts[sessionId] ?? 0) + delta;

      if (next === 0) delete sessionCheckedInCounts[sessionId];
      else sessionCheckedInCounts[sessionId] = next;
    }

    const checkedInCount = (row?.checkedInCount ?? 0) + change.attendees;

    if (row) {
      await ctx.db.patch("eventCheckInCounts", row._id, {
        checkedInCount,
        sessionCheckedInCounts,
      });
    } else {
      await ctx.db.insert("eventCheckInCounts", {
        eventId,
        shard,
        checkedInCount,
        sessionCheckedInCounts,
      });
    }
  }
}

async function checkInCountRows(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Array<Doc<"eventCheckInCounts">>> {
  return await ctx.db
    .query("eventCheckInCounts")
    .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId))
    .take(CHECK_IN_COUNT_SHARDS);
}

/**
 * Read an Event's Check-in counts by summing its `eventCheckInCounts` shards onto the counts stored on the Event before they moved there.
 * Reads at most `CHECK_IN_COUNT_SHARDS` rows; a caller in a Check-in mutation would conflict with every concurrent Check-in, so only read counts where they are shown.
 */
export async function readCheckInCounts(
  ctx: QueryCtx,
  event: Pick<Doc<"events">, "_id" | "checkedInCount" | "checkInSessions">,
): Promise<CheckInCounts> {
  const rows = await checkInCountRows(ctx, event._id);
  let checkedInCount = event.checkedInCount ?? 0;
  const sessionCheckedInCounts: Record<string, number> = {};

  for (const session of event.checkInSessions) {
    sessionCheckedInCounts[session.id] = session.checkedInCount ?? 0;
  }

  for (const row of rows) {
    checkedInCount += row.checkedInCount;

    for (const [sessionId, count] of Object.entries(row.sessionCheckedInCounts)) {
      if (Object.hasOwn(sessionCheckedInCounts, sessionId)) {
        sessionCheckedInCounts[sessionId] = (sessionCheckedInCounts[sessionId] ?? 0) + count;
      }
    }
  }

  for (const [sessionId, count] of Object.entries(sessionCheckedInCounts)) {
    sessionCheckedInCounts[sessionId] = Math.max(0, count);
  }

  return { checkedInCount: Math.max(0, checkedInCount), sessionCheckedInCounts };
}

/** Return one Check-in session's count from `counts`, or 0 when the session has none. */
export function sessionCheckedInCount(counts: CheckInCounts, sessionId: string): number {
  return counts.sessionCheckedInCounts[sessionId] ?? 0;
}

/** Remove a deleted Check-in session's leftover entries from every shard of the Event's Check-in counts. */
export async function forgetCheckInSessionCounts(
  ctx: MutationCtx,
  eventId: Id<"events">,
  sessionId: string,
): Promise<void> {
  for (const row of await checkInCountRows(ctx, eventId)) {
    if (!Object.hasOwn(row.sessionCheckedInCounts, sessionId)) continue;

    const sessionCheckedInCounts = { ...row.sessionCheckedInCounts };

    delete sessionCheckedInCounts[sessionId];
    await ctx.db.patch("eventCheckInCounts", row._id, { sessionCheckedInCounts });
  }
}

/** Delete every `eventCheckInCounts` shard of a deleted Event. */
export async function deleteCheckInCounts(ctx: MutationCtx, eventId: Id<"events">): Promise<void> {
  for (const row of await checkInCountRows(ctx, eventId)) {
    await ctx.db.delete("eventCheckInCounts", row._id);
  }
}
