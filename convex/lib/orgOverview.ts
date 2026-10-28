import type { Doc } from "@/convex/_generated/dataModel";
import { isPublicEventStatus } from "./eventStatus";

export const OVERVIEW_WORKING_SET_LIMIT = 5;

type OverviewBucket = "current" | "upcoming" | "draft";

type OverviewEvent = Pick<
  Doc<"events">,
  "_id" | "name" | "status" | "startDate" | "endDate" | "updatedAt"
>;

function isEnded(event: OverviewEvent, now: number): boolean {
  return event.endDate !== undefined && event.endDate < now;
}

function isCurrent(event: OverviewEvent, now: number): boolean {
  return (
    isPublicEventStatus(event.status) &&
    event.startDate !== undefined &&
    event.startDate <= now &&
    !isEnded(event, now)
  );
}

function isUpcoming(event: OverviewEvent, now: number): boolean {
  return isPublicEventStatus(event.status) && !isEnded(event, now) && !isCurrent(event, now);
}

function bucket(event: OverviewEvent, now: number): OverviewBucket | null {
  if (event.status === "draft") return "draft";

  if (isCurrent(event, now)) return "current";

  if (isUpcoming(event, now)) return "upcoming";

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

/** Current → upcoming → drafts, capped for the org Overview working set. */
export function selectOverviewWorkingSet(
  events: OverviewEvent[],
  now: number,
  limit = OVERVIEW_WORKING_SET_LIMIT,
): OverviewEvent[] {
  const current: OverviewEvent[] = [];
  const upcoming: OverviewEvent[] = [];
  const drafts: OverviewEvent[] = [];

  for (const event of events) {
    const kind = bucket(event, now);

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
