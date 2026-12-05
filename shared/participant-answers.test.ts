import { describe, expect, it } from "vite-plus/test";
import { type AnswerFieldForValidation, resolveAnswerString } from "@/shared/participant-answers";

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
    expect(resolveAnswerString(shirtField, "s")).toEqual({ optionId: "s", label: "Small" });
    expect(resolveAnswerString(shirtField, "Small")).toEqual({ optionId: "s", label: "Small" });
    expect(resolveAnswerString(shirtField, "  small ")).toEqual({ optionId: "s", label: "Small" });
  });

  it("prefers an option id over an option label that contains the same text", () => {
    const field: ResolvableAnswerField = {
      type: "select",
      options: [
        { id: "m", label: "Small" },
        { id: "wide", label: "m" },
      ],
    };

    expect(resolveAnswerString(field, "m")).toEqual({ optionId: "m", label: "Small" });
  });

  it("keeps a select string that matches no option so validation reports it", () => {
    expect(resolveAnswerString(shirtField, "Extra small")).toBe("Extra small");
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

  it("keeps a phone string unchanged without a country, and never rewrites non-strings", () => {
    expect(resolveAnswerString(phoneField, "021 123 4567")).toBe("021 123 4567");
    expect(resolveAnswerString(textField, "Plain text", "NZ")).toBe("Plain text");
    expect(resolveAnswerString(phoneField, { country: "NZ", text: "021 123 4567" }, "AU")).toEqual({
      country: "NZ",
      text: "021 123 4567",
    });
  });
});
