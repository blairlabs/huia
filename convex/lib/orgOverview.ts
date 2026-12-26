import type { Doc } from "@/convex/_generated/dataModel";
import { isPublicEventStatus } from "@/shared/event-status";

/** Default maximum number of Events returned for the Organisation overview working set. */
export const OVERVIEW_WORKING_SET_LIMIT = 5;

type OverviewBucket = "current" | "upcoming" | "draft";

type OverviewEvent = Pick<
  Doc<"events">,
  "_id" | "name" | "status" | "startDate" | "endDate" | "startTime" | "endTime" | "updatedAt"
>;

function isEnded(event: OverviewEvent, today: number): boolean {
  return event.endDate !== undefined && event.endDate < today;
}

function isCurrent(event: OverviewEvent, today: number): boolean {
  return (
    isPublicEventStatus(event.status) &&
    event.startDate !== undefined &&
    event.startDate <= today &&
    !isEnded(event, today)
  );
}

function isUpcoming(event: OverviewEvent, today: number): boolean {
  return isPublicEventStatus(event.status) && !isEnded(event, today) && !isCurrent(event, today);
}

function bucket(event: OverviewEvent, today: number): OverviewBucket | null {
  if (event.status === "draft") return "draft";

  if (isCurrent(event, today)) return "current";

  if (isUpcoming(event, today)) return "upcoming";

  return null;
}

function bySoonestStart(a: OverviewEvent, b: OverviewEvent): number {
  const aStart = a.startDate ?? Number.MAX_SAFE_INTEGER;
  const bStart = b.startDate ?? Number.MAX_SAFE_INTEGER;

  return aStart - bStart;
}

function byMostRecentlyUpdated(a: OverviewEvent, b: OverviewEvent): number {
  return b.updatedAt - a.updatedAt;
}

/** Select up to `limit` Events (default `OVERVIEW_WORKING_SET_LIMIT`) for the Organisation's calendar day `today`, prioritised as current by soonest start, then upcoming by soonest start, then Drafts by most recently updated, excluding ended non-Draft Events. */
export function selectOverviewWorkingSet<T extends OverviewEvent>(
  events: T[],
  today: number,
  limit = OVERVIEW_WORKING_SET_LIMIT,
): T[] {
  const current: T[] = [];
  const upcoming: T[] = [];
  const drafts: T[] = [];

  for (const event of events) {
    const kind = bucket(event, today);

    if (kind === "current") current.push(event);
    else if (kind === "upcoming") upcoming.push(event);
    else if (kind === "draft") drafts.push(event);
  }

  return [
    ...current.toSorted(bySoonestStart),
    ...upcoming.toSorted(bySoonestStart),
    ...drafts.toSorted(byMostRecentlyUpdated),
  ].slice(0, limit);
}
