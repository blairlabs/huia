import { z } from "zod";
import {
  SELECT_OPTIONS_REQUIRED_MESSAGE,
  activeParticipantFieldOptions,
  participantFieldLabelSchema,
  participantFieldOptionsSchema,
  participantFieldTypeSchema,
  selectOptionsMissing,
} from "@/shared/participant-fields";
import type { ParticipantFieldOption, ParticipantFieldType } from "@/shared/participant-fields";

/** Editable Participant Field select option with a stable client ID and raw label text. */
export type ParticipantFieldOptionDraft = { id: string; text: string };

/** Creates a blank option draft with a fresh random ID, or seeds its text. */
export function participantFieldOptionDraft(text = ""): ParticipantFieldOptionDraft {
  return { id: crypto.randomUUID(), text };
}

/** Input values for the Participant Field form before schema validation and transform. */
export type ParticipantFieldFormValues = z.input<typeof participantFieldFormSchema>;

/** Starting values for a new Participant Field: short text, optional, answered by Participants, with no options. */
export function emptyParticipantFieldForm(): ParticipantFieldFormValues {
  return { label: "", type: "text", required: false, filledBy: "participant", options: [] };
}

/** Maps a stored Participant Field to editable form values, keeping only active select options and defaulting `filledBy` to Participants. */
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

/** Validates Participant Field form values and transforms them into mutation input: select fields trim option labels, drop blank entries, and require at least one remaining option, while non-select fields drop options. */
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
