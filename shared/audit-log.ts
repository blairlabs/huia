import { v } from "convex/values";

/** Validates the audit log facet used to scope stored or searched filter options. */
export const auditFilterKind = v.union(v.literal("actor"), v.literal("action"), v.literal("event"));

/** Validates an audit log filter option with a query value separate from its display label. */
export const auditFilterOption = v.object({
  value: v.string(),
  label: v.string(),
});
