import { defineTable } from "convex/server";
import { v } from "convex/values";

/** Table definitions for 6-digit email Verification codes, Altcha proof-of-work HMAC secrets, and spent Altcha nonces. */
export const verificationTables = {
  verificationCodes: defineTable({
    eventId: v.id("events"),
    email: v.string(),
    requestHash: v.string(),
    codeHash: v.string(),
    failedAttempts: v.number(),
    expiresAt: v.number(),
  })
    .index("by_request_hash", ["requestHash"])
    .index("by_expires_at", ["expiresAt"]),

  altchaSecrets: defineTable({
    hmacSecret: v.string(),
  }),

  usedAltchaChallenges: defineTable({
    nonce: v.string(),
    expiresAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_expires_at", ["expiresAt"]),
};
