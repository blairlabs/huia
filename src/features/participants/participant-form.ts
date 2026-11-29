import { z } from "zod";
import { personEmailSchema, personNameSchema } from "@/shared/person";
import {
  isSelectAnswer,
  participantAnswersSchema,
  selectAnswerLabel,
  validateParticipantAnswers,
  type AnyParticipantAnswer,
  type ParticipantAnswerValue,
  type SelectAnswer,
} from "@/shared/participant-answers";
import {
  activeParticipantFieldOptions,
  type ParticipantFieldOption,
} from "@/shared/participant-fields";
import type { ParticipantField } from "@/features/participants/participant-types";

export function selectAnswerControl(
  fieldOptions: ParticipantFieldOption[] | undefined,
  value: AnyParticipantAnswer,
  onChange: (answer: SelectAnswer) => void,
  { includeRemoved }: { includeRemoved: boolean },
) {
  const active = activeParticipantFieldOptions(fieldOptions);
  const selected = isSelectAnswer(value) ? value : undefined;
  const removed = Boolean(selected && !active.some((option) => option.id === selected.optionId));
  const removedLabel = selected ? selectAnswerLabel(fieldOptions, selected) : "";

  return {
    options: [
      ...active.map((option) => ({ label: option.label, value: option.id })),
      ...(removed && includeRemoved && selected
        ? [{ label: `${removedLabel} (no longer offered)`, value: selected.optionId }]
        : []),
    ],
    selection: {
      value: selected?.optionId ?? "",
      onChange: (optionId: string) =>
        onChange({
          optionId,
          label: active.find((option) => option.id === optionId)?.label ?? removedLabel,
        }),
    },
  };
}

export function participantSchema(
  fields: ParticipantField[],
  storedAnswers: Record<string, ParticipantAnswerValue | undefined> = {},
) {
  return z
    .object({
      attendeeName: personNameSchema,
      attendeeEmail: personEmailSchema,
      sessionCheckIns: z.record(z.string(), z.boolean()),
      answers: participantAnswersSchema,
    })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx, { keptAnswers: storedAnswers });
    });
}

export type ParticipantFormValues = z.infer<ReturnType<typeof participantSchema>>;
