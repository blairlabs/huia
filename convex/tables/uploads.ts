import { defineTable } from "convex/server";
import { v } from "convex/values";

/** Convex validator identifying an Organisation Branding image slot (`icon` or `logo`). */
export const brandingField = v.union(v.literal("icon"), v.literal("logo"));

/** Table definitions for pending and claimed storage uploads across Sponsor logos, Organisation Branding, user avatars, Event banners, and orphaned storage sweeps. */
export const uploadTables = {
  badgeSponsorLogoUploads: defineTable({
    orgId: v.id("organizations"),
    eventId: v.id("events"),
    templateId: v.id("badgeTemplates"),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    claimedStorageId: v.optional(v.id("_storage")),
    updatedAt: v.number(),
  })
    .index("by_template_and_claimed_storage", ["templateId", "claimedStorageId"])
    .index("by_event", ["eventId"])
    .index("by_claimed_storage", ["claimedStorageId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  orgBrandingUploads: defineTable({
    orgId: v.id("organizations"),
    field: brandingField,
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org_and_field", ["orgId", "field"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  orphanedStorageSweeps: defineTable({
    sweptThrough: v.number(),
    pass: v.optional(v.object({ cutoff: v.number(), cursor: v.string() })),
  }),

  userAvatarUploads: defineTable({
    userId: v.id("users"),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),

  eventImageUploads: defineTable({
    orgId: v.id("organizations"),
    eventId: v.id("events"),
    widths: v.optional(v.union(v.array(v.number()), v.null())),
    pendingStorageId: v.optional(v.id("_storage")),
    pendingSecondStorageId: v.optional(v.id("_storage")),
    pendingThirdStorageId: v.optional(v.id("_storage")),
    pendingExpiresAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_event", ["eventId"])
    .index("by_pending_storage", ["pendingStorageId"])
    .index("by_pending_second_storage", ["pendingSecondStorageId"])
    .index("by_pending_third_storage", ["pendingThirdStorageId"])
    .index("by_pending_expires_at", ["pendingExpiresAt"]),
};
