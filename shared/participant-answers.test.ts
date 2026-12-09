import { describe, expect, it } from "vite-plus/test";
import type { Id } from "@/convex/_generated/dataModel";
import {
  type AnswerFieldForValidation,
  participantAnswerError,
  resolveAnswerString,
} from "@/shared/participant-answers";

function participantFieldId(value: string): Id<"participantFields"> {
  // SAFETY: Id is a branded string; the validator only echoes the field into error paths.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Id is a branded string; the validator only echoes the field into error paths.
  return value as Id<"participantFields">;
}

type ResolvableAnswerField = Pick<AnswerFieldForValidation, "type" | "options">;

const shirtField: ResolvableAnswerField = {
  type: "select",
  options: [
    { id: "s", label: "Small" },
    { id: "m", label: "Medium" },
  ],
};

const phoneField: ResolvableAnswerField = { type: "phone" };

const textField: ResolvableAnswerField = { type: "text" };

describe("resolveAnswerString", () => {
  it("resolves a select answer by option id, then by label case-insensitively", () => {
    expect(resolveAnswerString(shirtField, "s", "NZ")).toEqual({ optionId: "s", label: "Small" });
    expect(resolveAnswerString(shirtField, "Small", "NZ")).toEqual({
      optionId: "s",
      label: "Small",
    });
    expect(resolveAnswerString(shirtField, "  small ", "NZ")).toEqual({
      optionId: "s",
      label: "Small",
    });
  });

  it("leaves a string that is one option's id and another option's label unresolved", () => {
    const field: ResolvableAnswerField = {
      type: "select",
      options: [
        { id: "m", label: "Small" },
        { id: "wide", label: "m" },
      ],
    };

    expect(resolveAnswerString(field, "m", "NZ")).toBe("m");
    expect(resolveAnswerString(field, "wide", "NZ")).toEqual({ optionId: "wide", label: "m" });
    expect(resolveAnswerString(field, "Small", "NZ")).toEqual({ optionId: "m", label: "Small" });
  });

  it("keeps the stored answer for its label only when no active option matches", () => {
    const field: ResolvableAnswerField = {
      type: "select",
      options: [
        { id: "s", label: "Small", removedAt: 1 },
        { id: "m", label: "Medium" },
      ],
    };

    const kept = { optionId: "s", label: "Small" };

    expect(resolveAnswerString(field, "small", "NZ", kept)).toEqual(kept);
    expect(resolveAnswerString(field, "small", "NZ")).toBe("small");
    expect(resolveAnswerString(field, "Medium", "NZ", kept)).toEqual({
      optionId: "m",
      label: "Medium",
    });
  });

  it("prefers an active option over a removed stored answer whose label differs only in case", () => {
    const field: ResolvableAnswerField = {
      type: "select",
      options: [
        { id: "s", label: "Small", removedAt: 1 },
        { id: "s2", label: "SMALL" },
      ],
    };

    expect(resolveAnswerString(field, "SMALL", "NZ", { optionId: "s", label: "Small" })).toEqual({
      optionId: "s2",
      label: "SMALL",
    });
  });

  it("keeps a select string that matches no option so validation reports it", () => {
    expect(resolveAnswerString(shirtField, "Extra small", "NZ")).toBe("Extra small");
  });

  it("reads a phone string in the given country, or its own when international", () => {
    expect(resolveAnswerString(phoneField, "021 123 4567", "NZ")).toEqual({
      country: "NZ",
      text: "021 123 4567",
    });

    expect(resolveAnswerString(phoneField, "+61 412 345 678", "NZ")).toEqual({
      country: "AU",
      text: "+61 412 345 678",
    });
  });

  it("never rewrites a text answer or a phone object answer", () => {
    expect(resolveAnswerString(textField, "Plain text", "NZ")).toBe("Plain text");
    expect(resolveAnswerString(phoneField, { country: "NZ", text: "021 123 4567" }, "AU")).toEqual({
      country: "NZ",
      text: "021 123 4567",
    });
  });
});

describe("participantAnswerError", () => {
  const options = Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, label: `Option ${i + 1}` }));

  const selectField: AnswerFieldForValidation = {
    _id: participantFieldId("f"),
    label: "Shirt size",
    type: "select",
    required: false,
    options,
  };

  it("lists at most the first ten select options before an ellipsis", () => {
    expect(participantAnswerError(selectField, "Nope")).toBe(
      "Shirt size must be one of its options: Option 1, Option 2, Option 3, Option 4, Option 5, Option 6, Option 7, Option 8, Option 9, Option 10, …",
    );

    expect(participantAnswerError({ ...selectField, options: options.slice(0, 10) }, "Nope")).toBe(
      "Shirt size must be one of its options: Option 1, Option 2, Option 3, Option 4, Option 5, Option 6, Option 7, Option 8, Option 9, Option 10",
    );
  });

  it("names both options when a string is one option's id and another option's label", () => {
    const field: AnswerFieldForValidation = {
      ...selectField,
      options: [
        { id: "m", label: "Small" },
        { id: "wide", label: "m" },
      ],
    };

    expect(participantAnswerError(field, "m")).toBe(
      '"m" is ambiguous for Shirt size: it is the id of option "Small" and the label of another option. Send {"optionId":"m","label":"Small"} or {"optionId":"wide","label":"m"}',
    );
  });
});
