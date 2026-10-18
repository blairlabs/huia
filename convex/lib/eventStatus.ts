// Pure event status rules shared by Convex functions and the frontend.
// Keep this module free of server imports so `src/` can bundle it.
import type { Doc } from "@/convex/_generated/dataModel";

export type EventStatus = Doc<"events">["status"];

export const PUBLIC_EVENT_STATUSES = [
  "waitlist",
  "accepting",
  "closed",
] as const satisfies readonly EventStatus[];

const publicStatuses = new Set<EventStatus>(PUBLIC_EVENT_STATUSES);

const allowedStatusTransitions: Record<EventStatus, readonly EventStatus[]> = {
  draft: ["waitlist", "accepting"],
  waitlist: ["accepting"],
  accepting: ["closed"],
  closed: ["accepting"],
};

export function isPublicEventStatus(status: EventStatus): boolean {
  return publicStatuses.has(status);
}

export function isAcceptingRegistrations(status: EventStatus): boolean {
  return status === "accepting";
}

export function isWaitlistStatus(status: EventStatus): boolean {
  return status === "waitlist";
}

export function nextEventStatuses(status: EventStatus): readonly EventStatus[] {
  return allowedStatusTransitions[status];
}

export function isValidStatusTransition(from: EventStatus, to: EventStatus): boolean {
  return from === to || allowedStatusTransitions[from].includes(to);
}
