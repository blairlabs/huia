import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import {
  checkParticipantImportLimit,
  ID_IMPORT_LIMIT,
  ParticipantImportLimitExceeded,
} from "@/features/participants/participant-import";
import { shouldNeverHappen } from "@/shared/defects";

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
      message:
        "Cannot update more than 500 registrations at once. Split the file into files of 500 rows or fewer.",
    });
  });

  it("accepts a Registration ID update at the limit", () => {
    expect(checkParticipantImportLimit(true, ID_IMPORT_LIMIT)).toEqual(Result.succeed(true));
  });

  it("accepts a larger create import without a Registration ID column", () => {
    expect(checkParticipantImportLimit(false, ID_IMPORT_LIMIT + 1)).toEqual(Result.succeed(true));
  });
});
