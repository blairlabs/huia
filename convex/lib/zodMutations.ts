import { zodToConvexFields } from "convex-helpers/server/zod4";
import { ConvexError } from "convex/values";
import type { z } from "zod";
import { mutation, type MutationCtx } from "../_generated/server";

export function zMutation<Schema extends z.ZodObject, Returns>(definition: {
  args: Schema;
  handler: (ctx: MutationCtx, args: z.output<Schema>) => Promise<Returns>;
}) {
  return mutation({
    args: zodToConvexFields(definition.args.shape),
    handler: async (ctx, rawArgs) => {
      const parsed = await definition.args.safeParseAsync(rawArgs);

      if (!parsed.success) {
        const issues = parsed.error.issues.map(({ path, message }) => ({
          path: path.map(String),
          message,
        }));

        throw new ConvexError({ ZodError: issues });
      }

      return definition.handler(ctx, parsed.data);
    },
  });
}
