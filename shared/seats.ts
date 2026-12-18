import type { Doc } from "@/convex/_generated/dataModel";

type CountedEvent = Pick<Doc<"events">, "capacity" | "registeredCount" | "heldCount">;

/** Returns the raw seat balance for limited Capacity, subtracting occupied and held seats without clamping. */
export function freeSeats(event: CountedEvent): number {
  return event.capacity - event.registeredCount - event.heldCount;
}

/** Returns null for unlimited Capacity or the number of free seats floored at zero. */
export function spotsRemaining(event: CountedEvent): number | null {
  if (event.capacity <= 0) return null;

  return Math.max(0, freeSeats(event));
}

/** An Event is Full only if Capacity is limited and occupied plus held seats meet or exceed it. */
export function isEventFull(event: CountedEvent): boolean {
  return event.capacity > 0 && freeSeats(event) <= 0;
}

/** Counts all retained Registrations, including those whose seats have been released. */
export function countRegistrations(
  event: Pick<Doc<"events">, "registeredCount" | "releasedRegistrationCount">,
): number {
  return event.registeredCount + (event.releasedRegistrationCount ?? 0);
}
