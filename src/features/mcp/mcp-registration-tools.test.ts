import { describe, expect, it } from "vite-plus/test";
import { answersByParticipantFieldId } from "@/features/mcp/mcp-registration-tools";

const fields = Array.from({ length: 12 }, (_, i) => ({
  id: `id${i + 1}`,
  key: `question-${i + 1}`,
  archived: false,
  options: [],
}));

describe("answersByParticipantFieldId", () => {
  it("resolves answers by key or id", () => {
    expect(answersByParticipantFieldId({ "question-1": "a", id2: "b" }, fields)).toEqual({
      _tag: "ok",
      answers: { id1: "a", id2: "b" },
    });
  });

  it("lists the first ten valid keys for an unknown key", () => {
    expect(answersByParticipantFieldId({ x: "y" }, fields)).toEqual({
      _tag: "invalidFieldKeys",
      message:
        'Unknown Participant Field "x". Valid keys: question-1, question-2, question-3, question-4, question-5, question-6, question-7, question-8, question-9, question-10, …',
    });
  });
});
