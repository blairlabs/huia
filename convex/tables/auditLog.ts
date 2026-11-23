import { defineTable } from "convex/server";
import { v } from "convex/values";
import { auditFilterKind } from "@/shared/audit-log";
import { membershipRoleValidator } from "@/shared/permissions";

export const auditChangeValidator = v.object({
  field: v.string(),
  before: v.optional(v.string()),
  after: v.optional(v.string()),
});

export const auditTargetValidator = v.object({
  id: v.string(),
  registrationId: v.optional(v.id("registrations")),
  label: v.string(),
  changes: v.array(auditChangeValidator),
});

export const auditLogTables = {
  auditLog: defineTable({
    orgId: v.id("organizations"),
    actorId: v.id("users"),
    actorName: v.string(),
    actorAvatarUrl: v.optional(v.string()),
    actorRole: membershipRoleValidator,
    action: v.string(),
    eventId: v.optional(v.id("events")),
    eventName: v.optional(v.string()),
    targets: v.array(auditTargetValidator),
    details: v.optional(v.array(auditChangeValidator)),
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
    scope: v.optional(v.string()),
    remainingBatches: v.optional(v.number()),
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
