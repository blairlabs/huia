import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Source-of-truth notes:
 * - WorkOS owns identity + membership; we mirror users/orgs/memberships here.
 * - Convex owns the `owner` / `member` role and all authorisation decisions.
 */

export const membershipRole = v.union(v.literal("owner"), v.literal("member"));
export const membershipStatus = v.union(
  v.literal("pending"),
  v.literal("active"),
  v.literal("inactive"),
);
export const eventStatus = v.union(v.literal("draft"), v.literal("published"));
export const fieldType = v.union(
  v.literal("text"),
  v.literal("textarea"),
  v.literal("select"),
  v.literal("checkbox"),
);
export const registrationStatus = v.union(v.literal("registered"), v.literal("cancelled"));

export default defineSchema({
  users: defineTable({
    workosUserId: v.string(),
    email: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    profilePictureUrl: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_workos_id", ["workosUserId"]),

  organizations: defineTable({
    workosOrgId: v.string(),
    name: v.string(),
    slug: v.string(),
    logoStorageId: v.optional(v.id("_storage")),
    accentColor: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_workos_id", ["workosOrgId"])
    .index("by_slug", ["slug"]),

  memberships: defineTable({
    orgId: v.id("organizations"),
    userId: v.id("users"),
    workosMembershipId: v.string(),
    role: membershipRole,
    status: membershipStatus,
    updatedAt: v.number(),
  })
    .index("by_workos_id", ["workosMembershipId"])
    .index("by_org", ["orgId"])
    .index("by_user", ["userId"])
    .index("by_org_and_user", ["orgId", "userId"]),

  events: defineTable({
    orgId: v.id("organizations"),
    slug: v.string(),
    name: v.string(),
    status: eventStatus,
    registrationOpen: v.boolean(),
    /** Tiptap JSON document for the public rich-text description. */
    description: v.optional(v.any()),
    location: v.optional(v.string()),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    contactEmail: v.optional(v.string()),
    /** Fixed ticket price in cents; <= 0 means free (MVP is free only). */
    ticketPriceCents: v.number(),
    bannerStorageId: v.optional(v.id("_storage")),
    publishedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_slug", ["orgId", "slug"]),

  participantFields: defineTable({
    eventId: v.id("events"),
    key: v.string(),
    label: v.string(),
    type: fieldType,
    required: v.boolean(),
    options: v.optional(v.array(v.string())),
    order: v.number(),
    archivedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),

  registrations: defineTable({
    eventId: v.id("events"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    status: registrationStatus,
    /** Snapshotted answers keyed by participantField id. */
    fieldValues: v.record(
      v.string(),
      v.object({
        labelSnapshot: v.string(),
        typeSnapshot: fieldType,
        value: v.union(v.string(), v.boolean(), v.null()),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_event_and_email", ["eventId", "attendeeEmail"]),

  tickets: defineTable({
    registrationId: v.id("registrations"),
    eventId: v.id("events"),
    /** Public, shareable token for /t/:token. */
    accessToken: v.string(),
    /** Opaque token resolved server-side at check-in (room for rolling later). */
    checkInToken: v.string(),
    checkedInAt: v.optional(v.number()),
    checkedInBy: v.optional(v.id("memberships")),
    updatedAt: v.number(),
  })
    .index("by_registration", ["registrationId"])
    .index("by_event", ["eventId"])
    .index("by_access_token", ["accessToken"])
    .index("by_check_in_token", ["checkInToken"]),
});
