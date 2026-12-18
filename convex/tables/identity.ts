import { defineTable } from "convex/server";
import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod4";
import { richTextContent } from "@/convex/lib/richText";
import { organizationLinkPlatformSchema } from "@/shared/organizations";
import { membershipRoleValidator } from "@/shared/permissions";

/** Convex validator for Membership state (`active` or `inactive`). */
export const membershipStatus = v.union(v.literal("active"), v.literal("inactive"));

/** Table definitions for users, the single Organisation, Memberships, and Allowlist endpoint configuration. */
export const identityTables = {
  users: defineTable({
    subject: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    nameCustomized: v.boolean(),
    profilePictureUrl: v.optional(v.string()),
    avatarStorageId: v.optional(v.id("_storage")),
    avatarCustomized: v.boolean(),
    updatedAt: v.number(),
  })
    .index("by_subject", ["subject"])
    .index("by_avatar_storage", ["avatarStorageId"]),

  organizations: defineTable({
    name: v.string(),
    timeZone: v.string(),
    country: v.optional(v.string()),
    iconStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
    accentColor: v.optional(v.string()),
    publicDescription: v.optional(richTextContent),
    termsUrl: v.optional(v.string()),
    privacyUrl: v.optional(v.string()),
    refundPolicyUrl: v.optional(v.string()),
    allowAiAssistants: v.optional(v.boolean()),
    links: v.array(
      v.object({
        id: v.string(),
        platform: zodToConvex(organizationLinkPlatformSchema),
        url: v.string(),
      }),
    ),
    updatedAt: v.number(),
  }),

  memberships: defineTable({
    orgId: v.id("organizations"),
    userId: v.id("users"),
    role: membershipRoleValidator,
    status: membershipStatus,
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_org_and_user", ["orgId", "userId"])
    .index("by_org_and_status_and_role", ["orgId", "status", "role"]),

  allowlists: defineTable({
    orgId: v.id("organizations"),
    url: v.optional(v.string()),
    secret: v.optional(v.string()),
    revision: v.number(),
    refusalMessage: v.optional(v.string()),
    refusalLinkUrl: v.optional(v.string()),
    lastError: v.optional(v.string()),
    lastErrorAt: v.optional(v.number()),
    failureNotifiedAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_org", ["orgId"]),
};
