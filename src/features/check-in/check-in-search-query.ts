import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Time a search stays loaded and live after it leaves the screen, so repeating it shows results at once. The search on screen never expires. */
const FINISHED_SEARCH_GC_TIME = 30_000;

/**
 * Builds query options for the check-in screen's participant search; an empty term reads nothing.
 *
 * Each search is a live Convex subscription that every new registration re-runs, and a check-in desk makes
 * hundreds of them, so a finished one is dropped sooner than TanStack Query's default five minutes.
 */
export function checkInSearchQuery(eventId: Id<"events">, term: string) {
  return {
    ...convexQuery(api.registrations.searchForCheckIn, term ? { eventId, term } : "skip"),
    gcTime: FINISHED_SEARCH_GC_TIME,
  };
}
