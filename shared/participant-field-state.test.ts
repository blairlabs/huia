import { describe, expect, it } from "vite-plus/test";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import {
  ACTIVE_FIELD_LIMIT_MESSAGE,
  deriveParticipantFieldState,
  transitionParticipantField,
} from "@/shared/participant-field-state";

const NOW = 1_000;
const active = { kind: "active" } as const;
const archived = { kind: "archived", archivedAt: 500 } as const;

describe("participant field lifecycle", () => {
  it("derives active or archived from the archive time", () => {
    expect(deriveParticipantFieldState({})).toEqual(active);
    expect(deriveParticipantFieldState({ archivedAt: 500 })).toEqual(archived);
  });

  it("archives an active field once", () => {
    expect(transitionParticipantField(active, { type: "archive-requested", now: NOW })).toEqual({
      outcome: "applied",
      state: { kind: "archived", archivedAt: NOW },
      fields: { archivedAt: NOW, updatedAt: NOW },
    });
    expect(transitionParticipantField(archived, { type: "archive-requested", now: NOW })).toEqual({
      outcome: "ignored",
      state: archived,
    });
  });

  it("restores an archived field while there is room for another active field", () => {
    expect(
      transitionParticipantField(archived, {
        type: "restore-requested",
        now: NOW,
        activeFieldCount: MAX_PARTICIPANT_FIELDS - 1,
      }),
    ).toEqual({
      outcome: "applied",
      state: active,
      fields: { archivedAt: undefined, updatedAt: NOW },
    });
  });

  it("rejects a restore that would exceed the active field limit", () => {
    expect(
      transitionParticipantField(archived, {
        type: "restore-requested",
        now: NOW,
        activeFieldCount: MAX_PARTICIPANT_FIELDS,
      }),
    ).toEqual({ outcome: "rejected", state: archived, reason: ACTIVE_FIELD_LIMIT_MESSAGE });
  });

  it("ignores a restore of an active field", () => {
    expect(
      transitionParticipantField(active, {
        type: "restore-requested",
        now: NOW,
        activeFieldCount: MAX_PARTICIPANT_FIELDS,
      }),
    ).toEqual({ outcome: "ignored", state: active });
  });
});
