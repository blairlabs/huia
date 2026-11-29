import { z } from "zod";
import {
  type ParticipantFieldOption,
  type ParticipantFieldType,
  SELECT_OPTIONS_REQUIRED_MESSAGE,
  activeParticipantFieldOptions,
  participantFieldLabelSchema,
  participantFieldOptionsSchema,
  participantFieldTypeSchema,
  selectOptionsMissing,
} from "@/shared/participant-fields";

export type ParticipantFieldOptionDraft = { id: string; text: string };

export function participantFieldOptionDraft(text = ""): ParticipantFieldOptionDraft {
  return { id: crypto.randomUUID(), text };
}

export type ParticipantFieldFormValues = z.input<typeof participantFieldFormSchema>;

export function emptyParticipantFieldForm(): ParticipantFieldFormValues {
  return { label: "", type: "text", required: false, filledBy: "participant", options: [] };
}

export function participantFieldFormValues(field: {
  label: string;
  type: ParticipantFieldType;
  required: boolean;
  filledBy?: "participant" | "admin";
  options?: ParticipantFieldOption[];
}): ParticipantFieldFormValues {
  return {
    label: field.label,
    type: field.type,
    required: field.required,
    filledBy: field.filledBy ?? "participant",
    options: activeParticipantFieldOptions(field.options).map((option) => ({
      id: option.id,
      text: option.label,
    })),
  };
}

function parseOptions(options: ParticipantFieldOptionDraft[]) {
  return participantFieldOptionsSchema.safeParse(
    options.map((option) => ({ id: option.id, label: option.text })),
  );
}

const optionDraftSchema = z.object({ id: z.string(), text: z.string() });

export const participantFieldFormSchema = z
  .object({
    label: participantFieldLabelSchema,
    type: participantFieldTypeSchema,
    required: z.boolean(),
    filledBy: z.enum(["participant", "admin"]),
    options: z.array(optionDraftSchema),
  })
  .superRefine((value, ctx) => {
    if (value.type !== "select") return;

    const options = parseOptions(value.options);

    if (!options.success) {
      for (const issue of options.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message, path: ["options"] });
      }

      return;
    }

    if (!selectOptionsMissing(value.type, options.data)) return;

    ctx.addIssue({
      code: "custom",
      message: SELECT_OPTIONS_REQUIRED_MESSAGE,
      path: ["options"],
    });
  })
  .transform(({ options, ...field }) => ({
    ...field,
    options: field.type === "select" ? parseOptions(options).data : undefined,
  }));
