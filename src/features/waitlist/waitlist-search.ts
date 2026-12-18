import { z } from "zod";
import { sortOrderSchema, waitlistSortSchema } from "@/shared/table-page";

/** Route search schema for the Waitlist table; invalid sort, order or search values fall back to undefined. */
export const waitlistSearchSchema = z.object({
  sort: waitlistSortSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

/** Validated Waitlist table search parameters, with optional sort key, order and search term. */
export type WaitlistSearch = z.infer<typeof waitlistSearchSchema>;
