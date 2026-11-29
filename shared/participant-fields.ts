import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MAX_PARTICIPANT_FIELD_OPTIONS,
  PARTICIPANT_FIELD_LABEL_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_MAX_CHARS,
} from "@/shared/limits";

export const participantFieldFilledBySchema = z.enum(["participant", "admin"]);

export const participantFieldTypeSchema = z.enum([
  "text",
  "textarea",
  "select",
  "checkbox",
  "phone",
]);

export type ParticipantFieldType = z.infer<typeof participantFieldTypeSchema>;

export const participantFieldLabelSchema = z
  .string()
  .trim()
  .min(1, "Label is required")
  .max(
    PARTICIPANT_FIELD_LABEL_MAX_CHARS,
    `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters.`,
  );

export const participantFieldOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  removedAt: z.number().optional(),
});

export type ParticipantFieldOption = z.infer<typeof participantFieldOptionSchema>;

export function activeParticipantFieldOptions(options: ParticipantFieldOption[] | undefined) {
  return (options ?? []).filter((option) => option.removedAt === undefined);
}

export function optionLabelKey(label: string) {
  return label.trim().toLowerCase();
}

export const participantFieldOptionsSchema = z
  .array(participantFieldOptionSchema)
  .transform((options) =>
    options
      .map((option) => ({ ...option, label: option.label.trim() }))
      .filter((option) => option.removedAt !== undefined || option.label !== ""),
  )
  .pipe(
    z
      .array(
        z.object({
          id: z.string(),
          label: z
            .string()
            .max(
              PARTICIPANT_FIELD_OPTION_MAX_CHARS,
              `Participant field options can be at most ${PARTICIPANT_FIELD_OPTION_MAX_CHARS} characters.`,
            ),
          removedAt: z.number().optional(),
        }),
      )
      .refine(
        (options) => new Set(options.map((option) => option.id)).size === options.length,
        "Participant field options must have unique ids",
      )
      .refine(
        (options) => activeParticipantFieldOptions(options).length <= MAX_PARTICIPANT_FIELD_OPTIONS,
        `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS} options.`,
      )
      .refine(
        (options) =>
          new Set(
            activeParticipantFieldOptions(options).map((option) => optionLabelKey(option.label)),
          ).size === activeParticipantFieldOptions(options).length,
        "Participant field options must have different labels",
      ),
  );

export const SELECT_OPTIONS_REQUIRED_MESSAGE = "Add at least one option";

export function selectOptionsMissing(
  type: ParticipantFieldType,
  options: ParticipantFieldOption[] | undefined,
) {
  return type === "select" && activeParticipantFieldOptions(options).length === 0;
}

export const OPTIONS_CHANGED_MESSAGE =
  "The options changed while you were editing. Reopen the field and try again.";

export const createParticipantFieldArgs = z
  .object({
    eventId: zid("events"),
    label: participantFieldLabelSchema,
    type: participantFieldTypeSchema,
    required: z.boolean(),
    filledBy: participantFieldFilledBySchema.default("participant"),
    options: participantFieldOptionsSchema.optional(),
  })
  .superRefine((args, ctx) => {
    if (!selectOptionsMissing(args.type, args.options)) return;
    ctx.addIssue({ code: "custom", message: SELECT_OPTIONS_REQUIRED_MESSAGE, path: ["options"] });
  });

export const updateParticipantFieldArgs = z.object({
  fieldId: zid("participantFields"),
  label: participantFieldLabelSchema.optional(),
  type: participantFieldTypeSchema.optional(),
  required: z.boolean().optional(),
  filledBy: participantFieldFilledBySchema.optional(),
  options: participantFieldOptionsSchema.optional(),
  optionsRevision: z.number().optional(),
  order: z.number().optional(),
});
