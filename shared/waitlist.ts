import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { personEmailSchema, personNameSchema, personSchema } from "@/shared/person";

/** Validates a Waitlist Entry edit, with the values its form opened with as `opened`; changing the email resets notification state and may queue a Waitlist email. */
export const updateWaitlistEntryArgs = z.object({
  entryId: zid("waitlistEntries"),
  name: personNameSchema.optional(),
  email: personEmailSchema.optional(),
  opened: personSchema.optional(),
});
