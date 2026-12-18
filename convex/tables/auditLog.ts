import { defineTable } from "convex/server";
import { v } from "convex/values";
import { auditFilterKind } from "@/shared/audit-log";
import { membershipRoleValidator } from "@/shared/permissions";

/** Convex validator for a single field-level before/after diff on an audit target. */
export const auditChangeValidator = v.object({
  field: v.string(),
  before: v.optional(v.string()),
  after: v.optional(v.string()),
});

/** Convex validator for an affected record target and its field changes in an audit log entry. */
export const auditTargetValidator = v.object({
  id: v.string(),
  registrationId: v.optional(v.id("registrations")),
  label: v.string(),
  changes: v.array(auditChangeValidator),
});

/** Convex validator for the indirect channel metadata when an action runs through an AI assistant over MCP. */
export const auditViaValidator = v.object({ kind: v.literal("mcp"), clientName: v.string() });

/** Table definitions for audit log entries, filter facets, multi-batch operation tracking, paginated targets, and record links. */
export const auditLogTables = {
  auditLog: defineTable({
    orgId: v.id("organizations"),
    actorId: v.id("users"),
    actorName: v.string(),
    actorAvatarUrl: v.optional(v.string()),
    actorRole: membershipRoleValidator,
    via: v.optional(auditViaValidator),
    action: v.string(),
    eventId: v.optional(v.id("events")),
    eventName: v.optional(v.string()),
    targets: v.array(auditTargetValidator),
    paginatedTargets: v.optional(v.literal(true)),
    searchText: v.string(),
  })
    .index("by_org", ["orgId"])
    .index("by_actor_id_and_org", ["actorId", "orgId"])
    .index("by_action_and_org", ["action", "orgId"])
    .index("by_event_id_and_org", ["eventId", "orgId"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["orgId", "actorId", "action", "eventId"],
    }),
  auditLogFilterValues: defineTable({
    orgId: v.id("organizations"),
    kind: auditFilterKind,
    value: v.string(),
    label: v.string(),
  })
    .index("by_org_and_kind_and_value_and_label", ["orgId", "kind", "value", "label"])
    .searchIndex("search_label", { searchField: "label", filterFields: ["orgId", "kind"] }),
  auditLogOperations: defineTable({
    orgId: v.id("organizations"),
    actorId: v.id("users"),
    actorRole: membershipRoleValidator,
    entryId: v.optional(v.id("auditLog")),
    remainingBatches: v.number(),
  }),
  auditLogTargets: defineTable({
    entryId: v.id("auditLog"),
    target: auditTargetValidator,
  }).index("by_entry", ["entryId"]),
  auditLogRecordLinks: defineTable({
    orgId: v.id("organizations"),
    entryId: v.id("auditLog"),
    recordId: v.string(),
    entryTime: v.number(),
  })
    .index("by_org_and_record_id_and_entry_time", ["orgId", "recordId", "entryTime"])
    .index("by_entry_and_record_id", ["entryId", "recordId"]),
};
