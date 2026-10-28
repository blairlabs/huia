import type { Doc, Id } from "../_generated/dataModel";
import { LIST_LIMIT } from "./limits";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * An Event's fields, archived ones included, in creation order. An organiser
 * defines these by hand, so one Event's fields stay few; `limit` caps the read.
 */
export async function listParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
  limit = LIST_LIMIT,
): Promise<Doc<"participantFields">[]> {
  return await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(limit);
}

/** The Event's fields that are not archived, in creation order. */
export async function listActiveParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listParticipantFields(ctx, eventId);
  return fields.filter((field) => field.archivedAt === undefined);
}
