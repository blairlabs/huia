import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/**
 * Loads the public event payload for an org/event slug pair, shared by the
 * public event and register routes. Returns `undefined` while loading and
 * `null` when the event is not found.
 */
export function usePublicEvent(orgSlug: string, eventSlug: string) {
  return useQuery(api.events.getPublic, { orgSlug, eventSlug });
}
