import { z } from "zod";
import { paymentFilterSchema } from "@/shared/payments";
import { sortOrderSchema } from "@/shared/table-page";

/** Validates the Payments route search parameters, discarding invalid filter, order or query values. */
export const paymentsSearchSchema = z.object({
  filter: paymentFilterSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

/** Validated Payments route search parameters. */
export type PaymentsSearch = z.infer<typeof paymentsSearchSchema>;
