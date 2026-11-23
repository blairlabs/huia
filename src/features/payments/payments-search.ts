import { z } from "zod";
import { paymentFilterSchema } from "@/shared/payments";
import { sortOrderSchema } from "@/shared/table-page";

export const paymentsSearchSchema = z.object({
  filter: paymentFilterSchema.optional().catch(undefined),
  order: sortOrderSchema.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

export type PaymentsSearch = z.infer<typeof paymentsSearchSchema>;
