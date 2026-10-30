import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export async function listParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  // eslint-disable-next-line @convex-dev/no-collect-in-query -- Participant Fields are capped at MAX_PARTICIPANT_FIELDS_TOTAL per Event, and the full set is the key-uniqueness check.
  return await ctx.db
    .query("participantFields")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .collect();
}

export async function listActiveParticipantFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listParticipantFields(ctx, eventId);

  return fields.filter((field) => field.archivedAt === undefined);
}

export async function listParticipantFilledFields(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"participantFields">[]> {
  const fields = await listActiveParticipantFields(ctx, eventId);

  return fields.filter((field) => field.filledBy === "participant");
}
