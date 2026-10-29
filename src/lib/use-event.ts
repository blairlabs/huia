import { useQuery } from "@tanstack/react-query";
import { asId, useRouteParams } from "@/lib/ids";
import { eventByIdQuery } from "@/lib/convex-queries";

export function useEvent() {
  const { event } = useRouteParams();

  if (!event) throw new Error("Missing event route param");
  const eventId = asId<"events">(event);
  const { data: doc } = useQuery(eventByIdQuery(eventId));

  return { eventId, event: doc };
}
