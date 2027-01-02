import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  participantAnswersSchema,
  participantAnswerValueSchema,
} from "@/shared/participant-answers";
import { personEmailSchema, personNameSchema } from "@/shared/person";

const registrationDetailsSchema = z.object({
  attendeeName: z.string().optional(),
  attendeeEmail: z.string().optional(),
  answers: z.record(z.string(), participantAnswerValueSchema).optional(),
});

/** Stored name, email and answers of a Registration, or some of them. */
export type RegistrationDetails = z.infer<typeof registrationDetailsSchema>;

/**
 * Registration edit shape: a detail or answer left out keeps its stored value, and per-session
 * Check-ins take precedence. `replacing` holds the values the editor was shown for what they
 * changed; the edit is refused if someone else has changed one of them since.
 */
export const updateRegistrationArgs = z.object({
  registrationId: zid("registrations"),
  attendeeName: personNameSchema.optional(),
  attendeeEmail: personEmailSchema.optional(),
  answers: participantAnswersSchema.optional(),
  replacing: registrationDetailsSchema.optional(),
  checkedIn: z.boolean().optional(),
  sessionCheckIns: z.record(z.string().min(1), z.boolean()).optional(),
});
