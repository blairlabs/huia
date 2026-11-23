import { v } from "convex/values";

export const auditFilterKind = v.union(v.literal("actor"), v.literal("action"), v.literal("event"));

export const auditFilterOption = v.object({
  value: v.string(),
  label: v.string(),
});
