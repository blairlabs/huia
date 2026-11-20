import { isActiveParticipantField } from "@/shared/participant-field-state";
import { MAX_PARTICIPANT_FIELDS_TOTAL } from "@/shared/limits";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

export async function listParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(MAX_PARTICIPANT_FIELDS_TOTAL);

  return fields.toSorted((a, b) => a.order - b.order);
}

export async function listActiveParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listParticipantFields(ctx, eventId);

  return fields.filter(isActiveParticipantField);
}
