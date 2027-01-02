import { defineTable } from "convex/server";
import { v } from "convex/values";
import { confirmationResendReservationValidator } from "@/convex/lib/emailSendSeed";

/**
 * What a consumed Verification code was used for, by flow, so a replay of the same submission
 * returns it. A `checkout` outcome names `completedCheckoutId` when the submission found an earlier
 * payment already paid, so a replay returns that Checkout's Ticket.
 */
export const verificationCodeOutcomeValidator = v.union(
  v.object({
    flow: v.literal("waitlist-join"),
    entryId: v.id("waitlistEntries"),
    alreadyJoined: v.boolean(),
  }),
  v.object({ flow: v.literal("registration"), registrationId: v.id("registrations") }),
  v.object({
    flow: v.literal("checkout"),
    submissionKey: v.string(),
    fingerprint: v.string(),
    completedCheckoutId: v.optional(v.id("checkoutSessions")),
  }),
  v.object({
    flow: v.literal("ticket-resend"),
    registrationId: v.id("registrations"),
    resend: confirmationResendReservationValidator,
  }),
);

/** Table definitions for 6-digit email Verification codes, Altcha proof-of-work HMAC secrets, and spent Altcha nonces. */
export const verificationTables = {
  verificationCodes: defineTable({
    eventId: v.id("events"),
    email: v.string(),
    requestHash: v.string(),
    codeHash: v.string(),
    failedAttempts: v.number(),
    expiresAt: v.number(),
    consumed: v.optional(v.object({ at: v.number(), outcome: verificationCodeOutcomeValidator })),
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
