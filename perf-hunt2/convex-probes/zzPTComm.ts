import { v } from "convex/values";
import * as M from "./tables/communications";
import { internalQuery } from "./_generated/server";
export const noop = internalQuery({
  args: { i: v.number() },
  handler: async () => (Object.keys(M).length < 0 ? 1 : null),
});
