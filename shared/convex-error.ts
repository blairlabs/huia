import { z } from "zod";

export const convexErrorMessageSchema = z.union([
  z.string(),
  z
    .object({ ZodError: z.array(z.object({ message: z.string() })).min(1) })
    .transform(({ ZodError: [first] }) => first?.message ?? ""),
]);
