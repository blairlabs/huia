import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isEventFull, spotsRemaining } from "@/shared/seats";

/** An Event's Registration counts: occupied seats, held seats, and Registrations whose seats were released. */
export type RegistrationCounts = {
  registeredCount: number;
  heldCount: number;
  releasedRegistrationCount: number;
};

/** An Event document with its Registration counts read from `eventRegistrationCounts`. */
export type EventWithRegistrationCounts = Doc<"events"> & RegistrationCounts;

const COUNT_FIELDS = ["registeredCount", "heldCount", "releasedRegistrationCount"] as const;

async function countsRow(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"eventRegistrationCounts"> | null> {
  return await ctx.db
    .query("eventRegistrationCounts")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

/** The counts the stored Event document held before they moved to `eventRegistrationCounts`: the base its row's changes add to. */
async function storedBase(ctx: QueryCtx, eventId: Id<"events">): Promise<RegistrationCounts> {
  const stored = await ctx.db.get("events", eventId);

  return {
    registeredCount: stored?.registeredCount ?? 0,
    heldCount: stored?.heldCount ?? 0,
    releasedRegistrationCount: stored?.releasedRegistrationCount ?? 0,
  };
}

/**
 * Read an Event's Registration counts: its `eventRegistrationCounts` row added to the counts the stored Event document held before they moved there, each floored at zero.
 * Takes an id and reads the stored Event itself, so a caller can't pass an Event whose counts were already filled in and count them twice.
 * Reads one row, which every Registration, Seat hold and release writes, so read it only where counts are used: Capacity checks and pages that show them.
 */
export async function readRegistrationCounts(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<RegistrationCounts> {
  const [base, row] = await Promise.all([storedBase(ctx, eventId), countsRow(ctx, eventId)]);

  return {
    registeredCount: Math.max(0, base.registeredCount + (row?.registeredCount ?? 0)),
    heldCount: Math.max(0, base.heldCount + (row?.heldCount ?? 0)),
    releasedRegistrationCount: Math.max(
      0,
      base.releasedRegistrationCount + (row?.releasedRegistrationCount ?? 0),
    ),
  };
}

/** Return `event` with its Registration counts read by `readRegistrationCounts`, replacing whatever counts `event` carries. */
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

/** Return the Event's free seats floored at zero, or `null` for unlimited Capacity, whose counts are then not read. */
export async function readSpotsRemaining(
  ctx: QueryCtx,
  event: Doc<"events">,
): Promise<number | null> {
  return event.capacity > 0 ? spotsRemaining(await withRegistrationCounts(ctx, event)) : null;
}

/**
 * Add `change` to an Event's Registration counts, flooring each at zero as the counts on the Event were, and never write the Event.
 * Writes the Event's `eventRegistrationCounts` row, creating it on first use. The row holds the change since counts left the Event, so a value can be negative; `readRegistrationCounts` adds the stored Event's counts.
 * Takes an id and reads the stored Event itself, like `readRegistrationCounts`, so the base is never a caller's filled-in copy.
 */
export async function addRegistrationCounts(
  ctx: MutationCtx,
  eventId: Id<"events">,
  change: Partial<RegistrationCounts>,
): Promise<void> {
  if (COUNT_FIELDS.every((field) => (change[field] ?? 0) === 0)) return;

  const [stored, row] = await Promise.all([storedBase(ctx, eventId), countsRow(ctx, eventId)]);
  const next = { registeredCount: 0, heldCount: 0, releasedRegistrationCount: 0 };

  for (const field of COUNT_FIELDS) {
    const base = stored[field];
    const current = Math.max(0, base + (row?.[field] ?? 0));

    next[field] = Math.max(0, current + (change[field] ?? 0)) - base;
  }

  if (row) await ctx.db.patch("eventRegistrationCounts", row._id, next);
  else await ctx.db.insert("eventRegistrationCounts", { eventId, ...next });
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

/** Delete a deleted Event's `eventRegistrationCounts` row. */
export async function deleteRegistrationCounts(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<void> {
  const row = await countsRow(ctx, eventId);

  if (row) await ctx.db.delete("eventRegistrationCounts", row._id);
}
