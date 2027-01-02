import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isEventFull } from "@/shared/seats";

/** An Event's Registration counts: occupied seats, held seats, Registrations whose seats were released, and Waitlist Entries. */
export type RegistrationCounts = {
  registeredCount: number;
  heldCount: number;
  releasedRegistrationCount: number;
  waitlistCount: number;
};

/** An Event document with its Registration counts read from `eventRegistrationCounts`. */
export type EventWithRegistrationCounts = Doc<"events"> & RegistrationCounts;

const COUNT_FIELDS = [
  "registeredCount",
  "heldCount",
  "releasedRegistrationCount",
  "waitlistCount",
] as const;

/**
 * Number of `eventRegistrationCounts` rows an unlimited Event's counts are spread over.
 * A capacity-limited Event writes only `CAPACITY_SHARD`, so its Capacity check stays exact; reads always sum every row.
 * Raising it is safe; lowering it would leave rows that `countsRows` no longer reads.
 */
export const REGISTRATION_COUNT_SHARDS = 8;

const CAPACITY_SHARD = 0;

const ZERO_COUNTS: RegistrationCounts = {
  registeredCount: 0,
  heldCount: 0,
  releasedRegistrationCount: 0,
  waitlistCount: 0,
};

async function countsRows(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Array<Doc<"eventRegistrationCounts">>> {
  return await ctx.db
    .query("eventRegistrationCounts")
    .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId))
    .take(REGISTRATION_COUNT_SHARDS);
}

async function countsRow(
  ctx: QueryCtx,
  eventId: Id<"events">,
  shard: number,
): Promise<Doc<"eventRegistrationCounts"> | null> {
  return await ctx.db
    .query("eventRegistrationCounts")
    .withIndex("by_event_and_shard", (q) => q.eq("eventId", eventId).eq("shard", shard))
    .unique();
}

/** Sum `rows` without flooring. */
function summedCounts(rows: ReadonlyArray<Doc<"eventRegistrationCounts">>): RegistrationCounts {
  const total = { ...ZERO_COUNTS };

  for (const row of rows) {
    for (const field of COUNT_FIELDS) total[field] += row[field];
  }

  return total;
}

function flooredCounts(counts: RegistrationCounts): RegistrationCounts {
  return {
    registeredCount: Math.max(0, counts.registeredCount),
    heldCount: Math.max(0, counts.heldCount),
    releasedRegistrationCount: Math.max(0, counts.releasedRegistrationCount),
    waitlistCount: Math.max(0, counts.waitlistCount),
  };
}

/**
 * Read an Event's Registration counts: the sum of its `eventRegistrationCounts` rows, each count floored at zero.
 * Reads at most `REGISTRATION_COUNT_SHARDS` rows, which Registrations, Seat holds, releases and Waitlist changes write, so read them only where counts are used: Capacity checks and pages that show them.
 */
export async function readRegistrationCounts(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<RegistrationCounts> {
  return flooredCounts(summedCounts(await countsRows(ctx, eventId)));
}

/**
 * Return each Event with its Registration counts.
 * Reads the whole `eventRegistrationCounts` table in one range when it holds at most `rowLimit` rows, which is cheaper than one range per Event; otherwise reads per Event.
 */
export async function withEachRegistrationCounts(
  ctx: QueryCtx,
  events: ReadonlyArray<Doc<"events">>,
  rowLimit: number,
): Promise<EventWithRegistrationCounts[]> {
  const allRows = await ctx.db.query("eventRegistrationCounts").take(rowLimit + 1);

  if (allRows.length > rowLimit) {
    return await Promise.all(events.map((event) => withRegistrationCounts(ctx, event)));
  }

  const rowsByEvent = new Map<Id<"events">, Array<Doc<"eventRegistrationCounts">>>();

  for (const row of allRows) {
    const rows = rowsByEvent.get(row.eventId) ?? [];

    rows.push(row);
    rowsByEvent.set(row.eventId, rows);
  }

  return events.map((event) => ({
    ...event,
    ...flooredCounts(summedCounts(rowsByEvent.get(event._id) ?? [])),
  }));
}

/** Return `event` with its Registration counts read by `readRegistrationCounts`. */
export async function withRegistrationCounts(
  ctx: QueryCtx,
  event: Doc<"events">,
): Promise<EventWithRegistrationCounts> {
  return { ...event, ...(await readRegistrationCounts(ctx, event._id)) };
}

/** Report whether an Event is Full now. Unlimited Capacity is never Full, so its counts are not read. */
export async function readIsEventFull(ctx: QueryCtx, event: Doc<"events">): Promise<boolean> {
  return event.capacity > 0 && isEventFull(await withRegistrationCounts(ctx, event));
}

/**
 * Add `change` to an Event's Registration counts and never write the Event. Each row holds the sum of its signed changes, so one row alone can be negative.
 * A capacity-limited Event (or a deleted one) adds to `CAPACITY_SHARD`, reading every row first so each total floors at zero; its Capacity check reads the same rows, so concurrent Registrations conflict and Convex retries them.
 * An unlimited Event adds to one random row and reads no other, so concurrent Registrations rarely conflict; its totals floor at zero when read. A Capacity change reads every row and writes the Event, so it conflicts with an in-flight unlimited Registration rather than missing it.
 */
export async function addRegistrationCounts(
  ctx: MutationCtx,
  eventId: Id<"events">,
  change: Partial<RegistrationCounts>,
): Promise<void> {
  if (COUNT_FIELDS.every((field) => (change[field] ?? 0) === 0)) return;

  const event = await ctx.db.get("events", eventId);

  if (event && event.capacity <= 0) {
    const shard = (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % REGISTRATION_COUNT_SHARDS;

    await addToRow(ctx, eventId, shard, await countsRow(ctx, eventId, shard), change);

    return;
  }

  const rows = await countsRows(ctx, eventId);
  const total = summedCounts(rows);
  const floored: Partial<RegistrationCounts> = {};

  for (const field of COUNT_FIELDS) {
    const current = Math.max(0, total[field]);

    floored[field] = Math.max(0, current + (change[field] ?? 0)) - total[field];
  }

  const capacityRow = rows.find((row) => row.shard === CAPACITY_SHARD) ?? null;

  await addToRow(ctx, eventId, CAPACITY_SHARD, capacityRow, floored);
}

async function addToRow(
  ctx: MutationCtx,
  eventId: Id<"events">,
  shard: number,
  row: Doc<"eventRegistrationCounts"> | null,
  change: Partial<RegistrationCounts>,
): Promise<void> {
  const next = { ...ZERO_COUNTS };

  for (const field of COUNT_FIELDS) next[field] = (row?.[field] ?? 0) + (change[field] ?? 0);

  if (row) await ctx.db.patch("eventRegistrationCounts", row._id, next);
  else await ctx.db.insert("eventRegistrationCounts", { eventId, shard, ...next });
}

/** Return the Registration count change for deleting `registrations`: a released Registration no longer holds a seat, so it counts as released, not registered. */
export function removedRegistrationCounts(
  registrations: ReadonlyArray<Pick<Doc<"registrations">, "capacityReleasedAt">>,
): Partial<RegistrationCounts> {
  const released = registrations.filter((reg) => reg.capacityReleasedAt !== undefined).length;

  return {
    registeredCount: released - registrations.length,
    releasedRegistrationCount: -released,
  };
}

/** Delete every `eventRegistrationCounts` row of a deleted Event. */
export async function deleteRegistrationCounts(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<void> {
  for (const row of await countsRows(ctx, eventId)) {
    await ctx.db.delete("eventRegistrationCounts", row._id);
  }
}
