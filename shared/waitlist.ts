import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { personEmailSchema, personNameSchema } from "@/shared/person";

export const updateWaitlistEntryArgs = z.object({
  entryId: zid("waitlistEntries"),
  name: personNameSchema.optional(),
  email: personEmailSchema.optional(),
});
