import { zodToConvexFields } from "convex-helpers/server/zod4";
import { ConvexError } from "convex/values";
import type { z } from "zod";
import { mutation, type MutationCtx } from "../_generated/server";

function zodConvexError(error: z.ZodError) {
  const issues = error.issues.map(({ path, message }) => ({
    path: path.map(String),
    message,
  }));

  return new ConvexError({ ZodError: issues });
}

export function parseOrThrow<Schema extends z.ZodType>(
  schema: Schema,
  value: z.input<Schema>,
): z.output<Schema> {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw zodConvexError(parsed.error);

  return parsed.data;
}

export function zMutation<Schema extends z.ZodObject, Returns>(definition: {
  args: Schema;
  handler: (ctx: MutationCtx, args: z.output<Schema>) => Promise<Returns>;
}) {
  return mutation({
    args: zodToConvexFields(definition.args.shape),
    handler: async (ctx, rawArgs) => {
      const parsed = await definition.args.safeParseAsync(rawArgs);

      if (!parsed.success) throw zodConvexError(parsed.error);

      return definition.handler(ctx, parsed.data);
    },
  });
}
