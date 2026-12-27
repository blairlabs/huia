import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MAX_PARTICIPANT_FIELD_OPTIONS,
  MAX_PARTICIPANT_FIELD_OPTIONS_TOTAL,
  PARTICIPANT_FIELD_LABEL_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_ID_MAX_CHARS,
  PARTICIPANT_FIELD_OPTION_MAX_CHARS,
} from "@/shared/limits";

/** Marks whether public Registration may answer a field or it is Admin-only; Convex enforces access separately. */
export const participantFieldFilledBySchema = z.enum(["participant", "admin"]);

/** Supported field kinds. `text` and `textarea` use different controls but share the stored shape and answer limit. */
export const participantFieldTypeSchema = z.enum([
  "text",
  "textarea",
  "select",
  "checkbox",
  "phone",
]);

/** The field kind used to interpret and validate an answer. */
export type ParticipantFieldType = z.infer<typeof participantFieldTypeSchema>;

/** Trim the field's display label before checking that it is nonblank and within the length limit. */
export const participantFieldLabelSchema = z
  .string()
  .trim()
  .min(1, "Label is required")
  .max(
    PARTICIPANT_FIELD_LABEL_MAX_CHARS,
    `Participant field labels can be at most ${PARTICIPANT_FIELD_LABEL_MAX_CHARS} characters.`,
  );

const PARTICIPANT_FIELD_OPTION_ID_PATTERN = new RegExp(
  `^[A-Za-z0-9][\\w-]{0,${PARTICIPANT_FIELD_OPTION_ID_MAX_CHARS - 1}}$`,
);

const participantFieldOptionIdSchema = z
  .string()
  .regex(
    PARTICIPANT_FIELD_OPTION_ID_PATTERN,
    "Participant field option ids must start with a letter or digit and use only letters, digits, hyphens, or underscores.",
  );

/** Stored select option shape; checks the ID format but leaves label and list rules to other validators. */
export const participantFieldOptionSchema = z.object({
  id: participantFieldOptionIdSchema,
  label: z.string(),
  removedAt: z.number().optional(),
});

/** A select choice identified by ID, with `removedAt` set when retained for existing answers. */
export type ParticipantFieldOption = z.infer<typeof participantFieldOptionSchema>;

/** Return selectable options in their original order, treating an omitted list as empty. */
export function activeParticipantFieldOptions(options: ParticipantFieldOption[] | undefined) {
  return (options ?? []).filter((option) => option.removedAt === undefined);
}

/** Trim, collapse whitespace and lowercase a label for matching and duplicate checks, not display. */
export function optionLabelKey(label: string) {
  return label.trim().replaceAll(/\s+/g, " ").toLowerCase();
}

/** Editable option shape without removal metadata; accepts a raw label for later normalisation. */
export const participantFieldOptionInputSchema = z.object({
  id: participantFieldOptionIdSchema,
  label: z.string(),
});

/** Validation message when a select field has no active choices. */
export const SELECT_OPTIONS_REQUIRED_MESSAGE = "Add at least one option";

/**
 * Return the first list-level error or `null`; does not validate individual IDs or labels.
 * IDs must be unique across all options, while normalised labels must be unique only among active options.
 * Active and total counts have separate limits; an empty active list is allowed unless `requireActive` is set.
 */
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

/** Check each row's ID and label type first, then trim labels and drop blank rows before checking lengths and list rules. */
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

/** Check whether a select field has no active choices, even if removed options are still stored. */
export function selectOptionsMissing(
  type: ParticipantFieldType,
  options: ParticipantFieldOption[] | undefined,
) {
  return type === "select" && activeParticipantFieldOptions(options).length === 0;
}

/** Explain why an option edit was rejected, distinguishing an omitted revision from a stale one. */
export function optionsRevisionMismatchMessage(sent: number | undefined, current: number) {
  return sent === undefined
    ? `optionsRevision is required when options is provided; current is ${current}`
    : `The options changed since the field was loaded: optionsRevision ${sent} is stale; current is ${current}`;
}

/** Validate a new field, defaulting to participant-filled and requiring an active choice for select fields. */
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

/**
 * Validate the shape of a partial field edit. Omit `options` to leave them unchanged; a supplied
 * array, even `[]`, describes the desired active list, not a per-option patch. At write time,
 * an option edit requires a matching revision and checks the merged list, including removed
 * options retained for answers. The resulting select field must have an active choice.
 * `opened` holds the values the form opened with, with a revision standing for its options.
 */
export const updateParticipantFieldArgs = z.object({
  fieldId: zid("participantFields"),
  label: participantFieldLabelSchema.optional(),
  type: participantFieldTypeSchema.optional(),
  required: z.boolean().optional(),
  filledBy: participantFieldFilledBySchema.optional(),
  options: participantFieldOptionsSchema.optional(),
  optionsRevision: z.number().optional(),
  opened: z
    .object({
      label: participantFieldLabelSchema,
      type: participantFieldTypeSchema,
      required: z.boolean(),
      filledBy: participantFieldFilledBySchema.optional(),
      optionsRevision: z.number(),
    })
    .optional(),
  order: z.number().optional(),
});
