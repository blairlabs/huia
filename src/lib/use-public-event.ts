import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";

export function usePublicEvent(eventSlug: string) {
  return useQuery(convexQuery(api.events.getPublic, { eventSlug })).data;
}
