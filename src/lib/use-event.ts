import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { asId, useRouteParams } from "@/lib/ids";

export function useEvent() {
  const { event } = useRouteParams();

  if (!event) throw new Error("Missing event route param");
  const eventId = asId<"events">(event);
  const doc = useQuery(api.events.getById, { eventId });

  return { eventId, event: doc };
}
