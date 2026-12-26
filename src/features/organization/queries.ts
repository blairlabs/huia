import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/shared/limits";

/** Convex query options for the Organisation page's public Organisation data. */
export const orgPageQuery = convexQuery(api.organizations.getPublicPage, {});

const PUBLIC_EVENTS_NOW_STEP_MS = 15 * 60_000;

/**
 * Returns `now` rounded down to 15 minutes, for `publicEventsQuery`. Every visitor in the same 15
 * minutes shares one Convex cache entry, and the Organisation's calendar day is unchanged because
 * every time zone offset is a whole number of 15 minutes, so local midnight falls on a step.
 */
export function publicEventsNow(now: number = Date.now()): number {
  return now - (now % PUBLIC_EVENTS_NOW_STEP_MS);
}

/** Convex query options for one page of upcoming public Events on or after the Organisation's calendar day at `now` (epoch milliseconds) for the given pagination cursor. */
export const publicEventsQuery = (now: number, cursor: string | null) =>
  convexQuery(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor },
    now,
  });
