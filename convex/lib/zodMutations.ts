import { zCustomMutation } from "convex-helpers/server/zod4";
import { NoOp } from "convex-helpers/server/customFunctions";
import { ConvexError } from "convex/values";
import type { z } from "zod";
import {
  convexValidationErrorData,
  userFacingErrorMessage,
  type ConvexValidationIssue,
} from "@/shared/convex-error";
import { internalMutation } from "@/convex/_generated/server";

export { userFacingErrorMessage };

export const zInternalMutation = zCustomMutation(internalMutation, NoOp);

export function validationError(path: ConvexValidationIssue["path"], message: string) {
  return new ConvexError(convexValidationErrorData([{ path, message }]));
}

export function parseOrThrow<Schema extends z.ZodType>(
  schema: Schema,
  value: z.input<Schema>,
): z.output<Schema> {
  const parsed = schema.safeParse(value);

  if (parsed.success) return parsed.data;

  throw new ConvexError(
    convexValidationErrorData(
      parsed.error.issues.map(({ path, message }) => ({ path: path.map(String), message })),
    ),
  );
}
