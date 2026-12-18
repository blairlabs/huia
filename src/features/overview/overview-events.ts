import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

/** Event row in the overview working set, including its status and registration counts. */
export type OverviewEvent = FunctionReturnType<
  typeof api.events.queries.workingSetForOrg
>["events"][number];

/** Returns the first Open or Closed Event in the list, or null when none is ready for check-in. */
export function nextUpEvent<Event extends Pick<OverviewEvent, "status">>(
  events: ReadonlyArray<Event>,
): Event | null {
  return events.find((event) => event.status === "open" || event.status === "closed") ?? null;
}
