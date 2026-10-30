import { z } from "zod";

export const printablesSearchSchema = z.object({
  ids: z.string().optional(),
});
