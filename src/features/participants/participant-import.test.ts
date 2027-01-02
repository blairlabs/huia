import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import {
  autoMappings,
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

type ImportField = Parameters<typeof autoMappings>[1][number];

function field(label: string, details: Partial<ImportField> = {}): ImportField {
  return {
    _id: asId<"participantFields">(label),
    key: "key",
    label,
    type: "text",
    required: false,
    ...details,
  };
}

function importedAnswers(headers: string[], cells: string[], fields: ImportField[]) {
  const csv = { filename: "people.csv", headers, rows: [cells] };
  const [row] = buildRows(csv, autoMappings(headers, fields), fields, "NZ");

  return row?.answers;
}

describe("reading answers from a CSV row", () => {
  it("never reads the person's own name and email columns as answers", () => {
    const fields = [field("Name", { key: "badge-name" }), field("Email")];

    expect(importedAnswers(["Name", "Email"], ["Ada", "ada@example.com"], fields)).toEqual({});

    expect(
      importedAnswers(["Name", "Email", "Badge name"], ["Ada", "ada@example.com", "A"], fields),
    ).toEqual({ Name: "A" });
  });

  it("gives a column to the question with exactly its label, and to no other", () => {
    const fields = [field("Diet?"), field("Diet!"), field("👍")];

    expect(importedAnswers(["Diet!", "👍"], ["Vegan", "Yes"], fields)).toEqual({
      "Diet!": "Vegan",
      "👍": "Yes",
    });
  });

  it("clears an answer for a blank cell, but leaves it alone when a short row has no cell", () => {
    const fields = [field("Vegan", { type: "checkbox" }), field("Diet")];

    expect(importedAnswers(["Vegan", "Diet"], ["", ""], fields)).toEqual({ Vegan: null, Diet: "" });
    expect(importedAnswers(["Vegan", "Diet"], ["FALSE"], fields)).toEqual({ Vegan: false });
  });
});
