import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Loads the public event payload for an event slug, shared by the public event
 * and register routes. Returns `undefined` while loading and `null` when the
 * event is not found.
 */
export function usePublicEvent(eventSlug: string) {
  return useQuery(api.events.getPublic, { eventSlug });
}
