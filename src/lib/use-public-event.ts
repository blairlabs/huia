import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";

/**
 * Loads the public event payload for an event slug, shared by the public event
 * and register routes. Returns `undefined` while loading and `null` when the
 * event is not found.
 */
export function usePublicEvent(eventSlug: string) {
  return useQuery(convexQuery(api.events.getPublic, { eventSlug })).data;
}
