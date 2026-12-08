import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MAX_PARTICIPANT_FIELD_OPTIONS,
  MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL,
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

// eslint-disable-next-line regexp/use-ignore-case -- JSON Schema drops regex flags, so MCP agents would see a lowercase-only pattern.
const PARTICIPANT_FIELD_OPTION_ID_PATTERN = /^[A-Za-z0-9][\w-]{0,63}$/;

const participantFieldOptionIdSchema = z
  .string()
  .regex(
    PARTICIPANT_FIELD_OPTION_ID_PATTERN,
    "Participant field option ids must start with a letter or digit and use only letters, digits, hyphens, or underscores.",
  );

export const participantFieldOptionSchema = z.object({
  id: participantFieldOptionIdSchema,
  label: z.string(),
  removedAt: z.number().optional(),
});

export type ParticipantFieldOption = z.infer<typeof participantFieldOptionSchema>;

export function activeParticipantFieldOptions(options: ParticipantFieldOption[] | undefined) {
  return (options ?? []).filter((option) => option.removedAt === undefined);
}

export function optionLabelKey(label: string) {
  return label.trim().replaceAll(/\s+/g, " ").toLowerCase();
}

export const participantFieldOptionInputSchema = z.object({
  id: participantFieldOptionIdSchema,
  label: z.string(),
});

export const SELECT_OPTIONS_REQUIRED_MESSAGE = "Add at least one option";

export function participantFieldOptionsError(
  options: ParticipantFieldOption[],
  { requireActive = false }: { requireActive?: boolean } = {},
): string | null {
  const active = activeParticipantFieldOptions(options);

  if (requireActive && active.length === 0) {
    return SELECT_OPTIONS_REQUIRED_MESSAGE;
  }

  if (new Set(options.map((option) => option.id)).size !== options.length) {
    return "Participant field options must have unique ids";
  }

  if (active.length > MAX_PARTICIPANT_FIELD_OPTIONS) {
    return `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS} options.`;
  }

  if (options.length > MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL) {
    return `A participant field can have at most ${MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL} options, including removed ones with answers.`;
  }

  if (new Set(active.map((option) => optionLabelKey(option.label))).size !== active.length) {
    return "Participant field options must have different labels";
  }

  return null;
}

export const participantFieldOptionsSchema = z
  .array(participantFieldOptionInputSchema)
  .transform((options) =>
    options
      .map((option) => ({ id: option.id, label: option.label.trim() }))
      .filter((option) => option.label !== ""),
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
        }),
      )
      .superRefine((options, ctx) => {
        const message = participantFieldOptionsError(options);

        if (message) ctx.addIssue({ code: "custom", message });
      }),
  );

export function selectOptionsMissing(
  type: ParticipantFieldType,
  options: ParticipantFieldOption[] | undefined,
) {
  return type === "select" && activeParticipantFieldOptions(options).length === 0;
}

export function optionsRevisionMismatchMessage(sent: number | undefined, current: number) {
  return sent === undefined
    ? `optionsRevision is required when options is provided; current is ${current}`
    : `The options changed since the field was loaded: optionsRevision ${sent} is stale; current is ${current}`;
}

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
