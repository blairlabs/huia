import { z } from "zod";

const convexValidationIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export type ConvexValidationIssue = z.infer<typeof convexValidationIssueSchema>;

export function convexValidationErrorData(issues: ConvexValidationIssue[]) {
  return { ZodError: issues };
}

export const convexErrorMessageSchema = z
  .union([
    z.string(),
    z
      .object({ ZodError: z.array(convexValidationIssueSchema).min(1) })
      .transform(({ ZodError: [first] }) => first?.message ?? ""),
  ])
  .transform((message) => message.trim())
  .pipe(z.string().min(1));
