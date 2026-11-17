import { z } from "zod";
import { checkInFilterSchema, participantSortSchema, sortOrderSchema } from "@/shared/table-page";

export const participantsSearchSchema = z.object({
  sort: participantSortSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  checkIn: checkInFilterSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

export type ParticipantsSearch = z.infer<typeof participantsSearchSchema>;
