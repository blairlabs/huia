import type { Doc } from "@/convex/_generated/dataModel";

type CountedEvent = Pick<Doc<"events">, "capacity" | "registeredCount" | "heldCount">;

export function freeSeats(event: CountedEvent): number {
  return event.capacity - event.registeredCount - event.heldCount;
}

export function spotsRemaining(event: CountedEvent): number | null {
  if (event.capacity <= 0) return null;

  return Math.max(0, freeSeats(event));
}

export function isEventFull(event: CountedEvent): boolean {
  return event.capacity > 0 && freeSeats(event) <= 0;
}

export function countRegistrations(
  event: Pick<Doc<"events">, "registeredCount" | "releasedRegistrationCount">,
): number {
  return event.registeredCount + (event.releasedRegistrationCount ?? 0);
}
