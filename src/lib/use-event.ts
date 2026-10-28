import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { asId, useRouteParams } from "@/lib/ids";

export function useEvent() {
  const { event } = useRouteParams();

  if (!event) throw new Error("Missing event route param");
  const eventId = asId<"events">(event);
  const { data: doc } = useQuery(convexQuery(api.events.getById, { eventId }));

  return { eventId, event: doc };
}
