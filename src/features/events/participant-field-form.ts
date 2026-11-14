import { z } from "zod";
import {
  type ParticipantFieldType,
  SELECT_OPTIONS_REQUIRED_MESSAGE,
  participantFieldLabelSchema,
  participantFieldOptionsSchema,
  participantFieldTypeSchema,
  selectOptionsMissing,
} from "@/shared/participant-fields";

export type ParticipantFieldFormValues = z.input<typeof participantFieldFormSchema>;

export function emptyParticipantFieldForm(): ParticipantFieldFormValues {
  return { label: "", type: "text", required: false, filledBy: "participant", optionsText: "" };
}

export function participantFieldFormValues(field: {
  label: string;
  type: ParticipantFieldType;
  required: boolean;
  filledBy?: "participant" | "admin";
  options?: string[];
}): ParticipantFieldFormValues {
  return {
    label: field.label,
    type: field.type,
    required: field.required,
    filledBy: field.filledBy ?? "participant",
    optionsText: (field.options ?? []).join("\n"),
  };
}

function parseOptionsText(optionsText: string) {
  return participantFieldOptionsSchema.safeParse(optionsText.split("\n"));
}

export const participantFieldFormSchema = z
  .object({
    label: participantFieldLabelSchema,
    type: participantFieldTypeSchema,
    required: z.boolean(),
    filledBy: z.enum(["participant", "admin"]),
    optionsText: z.string(),
  })
  .superRefine((value, ctx) => {
    if (value.type !== "select") return;

    const options = parseOptionsText(value.optionsText);

    if (!options.success) {
      for (const issue of options.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: ["optionsText"] });
      }

      return;
    }

    if (!selectOptionsMissing(value.type, options.data)) return;

    ctx.addIssue({
      code: "custom",
      message: SELECT_OPTIONS_REQUIRED_MESSAGE,
      path: ["optionsText"],
    });
  })
  .transform(({ optionsText, ...field }) => ({
    ...field,
    options: field.type === "select" ? parseOptionsText(optionsText).data : undefined,
  }));
