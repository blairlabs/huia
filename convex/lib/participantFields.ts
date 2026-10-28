import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * An Event's fields, archived ones included, in creation order.
 *
 * The full set is the uniqueness check for field keys and the source of an
 * Event's order, so a capped read would silently drop fields. An organiser
 * defines these by hand, which keeps one Event's fields a small child
 * collection.
 */
export async function listParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  // eslint-disable-next-line @convex-dev/no-collect-in-query -- Fields are a small child collection by construction, and the full set is the key-uniqueness check.
  return await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .collect();
}

/** The Event's fields that are not archived, in creation order. */
export async function listActiveParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listParticipantFields(ctx, eventId);

  return fields.filter((field) => field.archivedAt === undefined);
}
