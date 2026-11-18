import { z } from "zod";
import { sortOrderSchema, waitlistSortSchema } from "@/shared/table-page";

export const waitlistSearchSchema = z.object({
  sort: waitlistSortSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

export type WaitlistSearch = z.infer<typeof waitlistSearchSchema>;
