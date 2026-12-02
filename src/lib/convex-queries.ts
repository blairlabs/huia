import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type EventDoc = NonNullable<FunctionReturnType<typeof api.events.queries.getById>>;

export type OrgDoc = NonNullable<FunctionReturnType<typeof api.organizations.get>>;

export function eventByIdQuery(eventId: Id<"events"> | undefined) {
  return convexQuery(api.events.queries.getById, eventId ? { eventId } : "skip");
}

export function currentUserQuery() {
  return convexQuery(api.users.current);
}

export function organizationQuery(enabled = true) {
  return convexQuery(api.organizations.get, enabled ? {} : "skip");
}
