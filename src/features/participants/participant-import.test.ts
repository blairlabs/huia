import { Result } from "effect";
import { describe, expect, it, test } from "vite-plus/test";
import {
  buildRows,
  checkParticipantImportLimit,
  ID_IMPORT_LIMIT,
  ParticipantImportLimitExceeded,
} from "@/features/participants/participant-import";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";

function failureOf<A, E>(result: Result.Result<A, E>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

describe("checkParticipantImportLimit", () => {
  it("fails when a Registration ID update exceeds the limit", () => {
    const failure = failureOf(checkParticipantImportLimit(true, ID_IMPORT_LIMIT + 1));

    expect(failure).toBeInstanceOf(ParticipantImportLimitExceeded);
    expect(failure._tag).toBe("ParticipantImportLimitExceeded");
    expect(failure).toMatchObject({
      operation: "checkParticipantImportLimit",
      reason: "RowLimitExceeded",
      limit: ID_IMPORT_LIMIT,
      rowCount: ID_IMPORT_LIMIT + 1,
      message: "Update by Registration ID has 501 rows, over the 500-row limit",
    });
  });

  it("accepts a Registration ID update at the limit", () => {
    expect(checkParticipantImportLimit(true, ID_IMPORT_LIMIT)).toEqual(Result.succeed(true));
  });

  it("accepts a larger create import without a Registration ID column", () => {
    expect(checkParticipantImportLimit(false, ID_IMPORT_LIMIT + 1)).toEqual(Result.succeed(true));
  });
});

test("leaves a blank checkbox cell unanswered and reads FALSE as not ticked", () => {
  const fieldId = asId<"participantFields">("field");

  const rows = buildRows(
    { filename: "people.csv", headers: ["Vegan"], rows: [["TRUE"], ["FALSE"], [""], [" "]] },
    { [`field:${fieldId}`]: "0" },
    [{ _id: fieldId, key: "vegan", label: "Vegan", type: "checkbox", required: false }],
    "NZ",
  );

  expect(rows.map(({ answers }) => answers[fieldId])).toEqual([true, false, null, null]);
});
