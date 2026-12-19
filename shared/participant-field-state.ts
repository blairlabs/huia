import type { Doc } from "@/convex/_generated/dataModel";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import { applied, ignored, rejected } from "@/shared/state-machine";
import type { TransitionResult } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";

/** The stored archive marker; an absent timestamp means the Participant Field is active. */
export type ParticipantFieldSource = Pick<Doc<"participantFields">, "archivedAt">;

/** Lifecycle state with the original archive time in Unix milliseconds when archived. */
export type ParticipantFieldState = { kind: "active" } | { kind: "archived"; archivedAt: number };

/**
 * Archive or restore request with the time in Unix milliseconds.
 * Restore requests also carry the Event's active field count before the restore.
 */
export type ParticipantFieldEvent =
  | { type: "archive-requested"; now: number }
  | { type: "restore-requested"; now: number; activeFieldCount: number };

/** Lifecycle decision that includes a database patch only when the state changes. */
export type ParticipantFieldTransition = TransitionResult<
  ParticipantFieldState,
  Pick<Doc<"participantFields">, "archivedAt" | "updatedAt">
>;

/** Message for hitting an Event's active Participant Field limit; archived fields do not count. */
export const ACTIVE_FIELD_LIMIT_MESSAGE = `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields. Archive one first.`;

/** Read lifecycle state from `archivedAt`; any defined timestamp marks the field archived. */
export function deriveParticipantFieldState(field: ParticipantFieldSource): ParticipantFieldState {
  if (field.archivedAt === undefined) return { kind: "active" };

  return { kind: "archived", archivedAt: field.archivedAt };
}

/** Test whether the field is unarchived, independently of who can fill it. */
export function isActiveParticipantField(field: ParticipantFieldSource): boolean {
  return deriveParticipantFieldState(field).kind === "active";
}

/**
 * Compute an archive or restore patch without writing it or checking permissions.
 * Ignore requests already in the target state before checking capacity. Reject an archived field's
 * restore when the supplied active count is at or above the limit.
 */
export function transitionParticipantField(
  state: ParticipantFieldState,
  event: ParticipantFieldEvent,
): ParticipantFieldTransition {
  switch (event.type) {
    case "archive-requested":
      if (state.kind === "archived") return ignored(state);

      return applied(
        { kind: "archived", archivedAt: event.now },
        { archivedAt: event.now, updatedAt: event.now },
      );
    case "restore-requested":
      if (state.kind === "active") return ignored(state);

      if (event.activeFieldCount >= MAX_PARTICIPANT_FIELDS) {
        return rejected(state, ACTIVE_FIELD_LIMIT_MESSAGE);
      }

      return applied({ kind: "active" }, { archivedAt: undefined, updatedAt: event.now });
    default:
      return casesHandled(event);
  }
}
