import { z } from "zod";
import { personEmailSchema, personNameSchema } from "@/shared/person";
import {
  participantAnswersSchema,
  selectOptionId,
  validateParticipantAnswers,
  type ParticipantAnswerValue,
} from "@/shared/participant-answers";
import type { ParticipantField } from "@/features/participants/participant-types";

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
      const keptOptionIds = Object.fromEntries(
        fields.map((field) => [field._id, selectOptionId(storedAnswers[field._id])]),
      );

      validateParticipantAnswers(value.answers, fields, ctx, { keptOptionIds });
    });
}

export type ParticipantFormValues = z.infer<ReturnType<typeof participantSchema>>;
