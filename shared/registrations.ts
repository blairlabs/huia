import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { participantAnswersSchema } from "@/shared/participant-answers";
import { personEmailSchema, personNameSchema } from "@/shared/person";

/** Registration edit shape: supplied `answers` replace unless `partialAnswers` is set; per-session Check-ins take precedence. */
export const updateRegistrationArgs = z.object({
  registrationId: zid("registrations"),
  attendeeName: personNameSchema.optional(),
  attendeeEmail: personEmailSchema.optional(),
  answers: participantAnswersSchema.optional(),
  partialAnswers: z.boolean().optional(),
  checkedIn: z.boolean().optional(),
  sessionCheckIns: z.record(z.string().min(1), z.boolean()).optional(),
});
