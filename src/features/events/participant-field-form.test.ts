import type { FunctionArgs } from "convex/server";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import type { z } from "zod";
import type { api } from "@/convex/_generated/api";
import {
  emptyParticipantFieldForm,
  participantFieldFormSchema,
} from "@/features/events/participant-field-form";
import { MAX_PARTICIPANT_FIELD_OPTIONS, PARTICIPANT_FIELD_OPTION_MAX_CHARS } from "@/shared/limits";

function parse(values: Partial<ReturnType<typeof emptyParticipantFieldForm>>) {
  return participantFieldFormSchema.safeParse({
    ...emptyParticipantFieldForm(),
    label: "Dietary requirements",
    ...values,
  });
}

function draft(text: string, index: number) {
  return { id: `option-${index}`, text };
}

function drafts(texts: string[]) {
  return texts.map(draft);
}

function fullOptionList() {
  return Array.from({ length: MAX_PARTICIPANT_FIELD_OPTIONS }, (_, i) => `Option ${i + 1}`);
}

describe("participantFieldFormSchema", () => {
  it("accepts a full option list with blank entries", () => {
    const result = parse({
      type: "select",
      options: drafts(
        fullOptionList()
          .flatMap((option) => [option, ""])
          .concat(" "),
      ),
    });

    expect(result.success ? result.data.options?.map((option) => option.label) : null).toEqual(
      fullOptionList(),
    );
  });

  it("rejects more than the maximum number of options on the options field", () => {
    const result = parse({
      type: "select",
      options: drafts([...fullOptionList(), "One more"]),
    });

    expect(result.success ? [] : result.error.issues.map(({ path }) => path)).toEqual([
      ["options"],
    ]);
  });

  it("requires at least one option for a select field", () => {
    const result = parse({ type: "select", options: drafts(["", " "]) });

    expect(result.success ? [] : result.error.issues.map(({ message }) => message)).toEqual([
      "Add at least one option",
    ]);
  });

  it("ignores hidden options once the type is no longer select", () => {
    const result = parse({
      type: "text",
      options: drafts(["x".repeat(PARTICIPANT_FIELD_OPTION_MAX_CHARS + 1)]),
    });

    expect(result.success && result.data.options).toBeUndefined();
  });

  it("produces arguments the create mutation accepts", () => {
    expectTypeOf<z.output<typeof participantFieldFormSchema>>().toExtend<
      Omit<FunctionArgs<typeof api.participantFields.create>, "eventId">
    >();
  });
});
