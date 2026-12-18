import { defineTable } from "convex/server";
import { v } from "convex/values";
import { emailAttachment } from "@/convex/lib/emailAttachment";

/** Table definitions for development-only email outbox simulation and database seed state tracking. */
export const devTables = {
  devOutbox: defineTable({
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    html: v.string(),
    attachments: v.optional(v.array(emailAttachment)),
    idempotencyKey: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("bounced"),
      v.literal("complained"),
    ),
  }).index("by_idempotency_key", ["idempotencyKey"]),

  devSeedState: defineTable({
    key: v.string(),
    seededAt: v.number(),
  }).index("by_key", ["key"]),
};
