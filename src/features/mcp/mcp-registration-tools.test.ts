import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import {
  answersByParticipantFieldId,
  participantFieldKeysMessage,
} from "@/features/mcp/mcp-registration-tools";
import type { ParticipantFieldKeysInvalid } from "@/features/mcp/mcp-registration-tools";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf<A>(
  result: Result.Result<A, ParticipantFieldKeysInvalid>,
): ParticipantFieldKeysInvalid {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

const fields = Array.from({ length: 12 }, (_, i) => ({
  id: `id${i + 1}`,
  key: `question-${i + 1}`,
  archived: false,
  options: [],
}));

describe("answersByParticipantFieldId", () => {
  it("resolves answers by key or id", () => {
    expect(answersByParticipantFieldId({ "question-1": "a", id2: "b" }, fields)).toEqual(
      Result.succeed({ id1: "a", id2: "b" }),
    );
  });

  it("lists the first ten valid keys for an unknown key", () => {
    const failure = failureOf(answersByParticipantFieldId({ x: "y" }, fields));

    expect(failure).toMatchObject({ unknownKeys: ["x"], duplicates: [] });
    expect(participantFieldKeysMessage(failure)).toBe(
      'Unknown participant field "x". Valid keys: question-1, question-2, question-3, question-4, question-5, question-6, question-7, question-8, question-9, question-10, …',
    );
  });

  it("names a field answered by both its key and its id", () => {
    const failure = failureOf(answersByParticipantFieldId({ "question-1": "a", id1: "b" }, fields));

    expect(failure).toMatchObject({
      unknownKeys: [],
      duplicates: [{ fieldKey: "question-1", firstKey: "question-1", secondKey: "id1" }],
    });
    expect(participantFieldKeysMessage(failure)).toBe(
      'Participant field "question-1" is answered twice, as "question-1" and "id1"; answer it once',
    );
  });
});
