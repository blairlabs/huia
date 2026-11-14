import type { Doc } from "@/convex/_generated/dataModel";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import { applied, ignored, rejected, type TransitionResult } from "@/shared/state-machine";

export type ParticipantFieldSource = Pick<Doc<"participantFields">, "archivedAt">;

export type ParticipantFieldState = { kind: "active" } | { kind: "archived"; archivedAt: number };

export type ParticipantFieldEvent =
  | { type: "archive-requested"; now: number }
  | { type: "restore-requested"; now: number; activeFieldCount: number };

export type ParticipantFieldTransition = TransitionResult<
  ParticipantFieldState,
  Pick<Doc<"participantFields">, "archivedAt" | "updatedAt">
>;

export const ACTIVE_FIELD_LIMIT_MESSAGE = `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields. Archive one first.`;

export function deriveParticipantFieldState(field: ParticipantFieldSource): ParticipantFieldState {
  if (field.archivedAt === undefined) return { kind: "active" };

  return { kind: "archived", archivedAt: field.archivedAt };
}

export function isActiveParticipantField(field: ParticipantFieldSource): boolean {
  return deriveParticipantFieldState(field).kind === "active";
}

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
  }
}
