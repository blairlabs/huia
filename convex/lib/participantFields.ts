import { isActiveParticipantField } from "@/shared/participant-field-state";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

/** Return all Participant Fields (active and archived) for `eventId`, sorted ascending by `order`. */
export async function listParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  // eslint-disable-next-line @convex-dev/no-collect-in-query -- Participant Fields are capped at MAX_PARTICIPANT_FIELDS_TOTAL per Event, and the full set is the key-uniqueness check.
  const fields = await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .collect();

  return fields.toSorted((a, b) => a.order - b.order);
}

/** Return non-archived Participant Fields for `eventId`, sorted ascending by `order`. */
export async function listActiveParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listParticipantFields(ctx, eventId);

  return fields.filter(isActiveParticipantField);
}
