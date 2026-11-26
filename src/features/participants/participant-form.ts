import { z } from "zod";
import { personEmailSchema, personNameSchema } from "@/shared/person";
import { participantAnswersSchema, validateParticipantAnswers } from "@/shared/participant-answers";
import type { ParticipantField } from "@/features/participants/participant-types";

export function participantSchema(fields: ParticipantField[]) {
  return z
    .object({
      attendeeName: personNameSchema,
      attendeeEmail: personEmailSchema,
      sessionCheckIns: z.record(z.string(), z.boolean()),
      answers: participantAnswersSchema,
    })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx);
    });
}

export type ParticipantFormValues = z.infer<ReturnType<typeof participantSchema>>;
