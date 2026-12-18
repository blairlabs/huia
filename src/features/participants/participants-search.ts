import { z } from "zod";
import {
  checkInFilterSchema,
  participantSortSchema,
  sessionCheckInFilterSchema,
  sortOrderSchema,
} from "@/shared/table-page";

/** Validate Participant list search params; invalid sort, order, or Check-in values fall back to undefined instead of failing navigation. */
export const participantsSearchSchema = z.object({
  sort: participantSortSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  checkIn: checkInFilterSchema.optional().catch(undefined),
  sessionCheckIn: sessionCheckInFilterSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

/** Search params for the Participant list table, as parsed by `participantsSearchSchema`. */
export type ParticipantsSearch = z.infer<typeof participantsSearchSchema>;
