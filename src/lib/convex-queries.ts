import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Non-null Event document returned by `api.events.queries.getById`. */
export type EventDoc = NonNullable<FunctionReturnType<typeof api.events.queries.getById>>;

/** Non-null Organisation document returned by `api.organizations.get`. */
export type OrgDoc = NonNullable<FunctionReturnType<typeof api.organizations.get>>;

/** Builds a Convex query options object for an Event by ID, skipping execution when `eventId` is `undefined`. */
export function eventByIdQuery(eventId: Id<"events"> | undefined) {
  return convexQuery(api.events.queries.getById, eventId ? { eventId } : "skip");
}

/** Builds a Convex query options object for the signed-in user record. */
export function currentUserQuery() {
  return convexQuery(api.users.current);
}

/** Builds a Convex query options object for the Organisation document, skipping execution when `enabled` is `false`. */
export function organizationQuery(enabled = true) {
  return convexQuery(api.organizations.get, enabled ? {} : "skip");
}
