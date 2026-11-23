import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type OverviewEvent = FunctionReturnType<
  typeof api.events.queries.workingSetForOrg
>["events"][number];

export function nextUpEvent<Event extends Pick<OverviewEvent, "status">>(
  events: ReadonlyArray<Event>,
): Event | null {
  return events.find((event) => event.status === "accepting" || event.status === "closed") ?? null;
}
