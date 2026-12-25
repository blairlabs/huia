import { useQuery } from "@tanstack/react-query";
import { useRouteParams } from "@/lib/ids";
import { asId } from "@/shared/ids";
import { eventByIdQuery } from "@/lib/convex-queries";
import { shouldNeverHappen } from "@/shared/defects";

/**
 * Read the current `$event` route parameter as a typed Convex Event ID and subscribe to its Event document.
 *
 * @returns The typed `eventId` and reactive `event` document (`undefined` while loading or on error without cached data, `null` when missing or a Draft the caller cannot read).
 * @throws {Error} When invoked outside a route defining the `$event` parameter.
 */
export function useEvent() {
  const { event } = useRouteParams();

  if (!event) shouldNeverHappen("Missing event route param");
  const eventId = asId<"events">(event);
  const { data: doc } = useQuery(eventByIdQuery(eventId));

  return { eventId, event: doc };
}
