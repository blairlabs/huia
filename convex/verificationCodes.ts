import { ConvexError, v } from "convex/values";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { withRegistrationCounts } from "@/convex/lib/registrationCounts";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import { publicMutation } from "@/convex/lib/functions";
import { createAltchaChallenge, verifyAltchaPayload } from "@/convex/lib/altcha";
import type { AltchaPayloadError, AltchaVerificationError } from "@/convex/lib/altcha";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { requirePublicEventBySlug } from "@/convex/lib/events";
import { logSweep } from "@/convex/lib/log";
import { limitPublicSubmission } from "@/convex/lib/publicSubmissions";
import { issueVerificationCode, spendVerificationAttempt } from "@/convex/lib/verificationCodes";
import type { VerificationCodeRateLimitedError } from "@/convex/lib/verificationCodes";
import { canJoinWaitlist } from "@/convex/lib/waitlistEmails";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { casesHandled } from "@/shared/defects";
import { isOpenStatus } from "@/shared/event-status";
import { personEmailSchema } from "@/shared/person";

const SWEEP_BATCH = 200;

const SHARED_LIMIT_RETRY_ADVICE =
  "Wait a minute, then try again. You may need to try more than once.";

function secondsUntil(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));

  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

function verificationCodeRateLimitMessage(error: VerificationCodeRateLimitedError): string {
  switch (error.reason) {
    case "RequesterExhausted":
      return `Too many codes were requested from your network. ${SHARED_LIMIT_RETRY_ADVICE}`;
    case "EmailCooldown":
      return `Wait ${secondsUntil(error.retryAfterMs)} before requesting another code`;
    case "EmailDailyExhausted":
    case "RecipientDailyExhausted":
      return "Too many codes were sent to this email today. Try again tomorrow.";
    case "DeploymentExhausted":
      return "Too many codes are being sent right now. Try again in a few minutes.";
    default:
      return casesHandled(error.reason, "Unknown verification code rate limit reason");
  }
}

const ALTCHA_FAILED_MESSAGE = "The spam check failed. Wait for it to finish, then try again.";

function altchaRejectionMessage(error: AltchaPayloadError | AltchaVerificationError): string {
  return Match.valueTags(error, {
    AltchaPayloadError: () => ALTCHA_FAILED_MESSAGE,
    AltchaVerificationError: ({ reason }) => {
      switch (reason) {
        case "Expired":
          return "The spam check expired. Wait for it to finish again, then try again.";
        case "Unverified":
        case "Replayed":
          return ALTCHA_FAILED_MESSAGE;
        default:
          return casesHandled(reason, "Unknown ALTCHA rejection reason");
      }
    },
  });
}

/** Create a signed Altcha proof-of-work challenge for a public Event form submission. */
export const altchaChallenge = publicMutation({
  args: {},
  handler: async (ctx) => await createAltchaChallenge(ctx),
});

/** Record one failed attempt against a Verification code (for example after an Allowlist refusal). */
export const spendAttempt = internalMutation({
  args: { verificationCodeId: v.id("verificationCodes") },
  handler: async (ctx, { verificationCodeId }) => {
    await spendVerificationAttempt(ctx, verificationCodeId);
  },
});

/**
 * Issue a single-use Verification code for a public Event submission and schedule its delivery email.
 *
 * @throws {ConvexError} When the spam check is malformed, expired, unverified or already used, or when a rate limit is exhausted, so the transaction rolls back the spent Altcha challenge and any rate-limit tokens already consumed.
 */
export const issue = internalMutation({
  args: {
    eventSlug: v.string(),
    email: v.string(),
    altcha: v.string(),
    requester: v.string(),
  },
  handler: async (ctx, args) => {
    const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isOpenStatus(event.status) && !canJoinWaitlist(await withRegistrationCounts(ctx, event))) {
      throw new ConvexError("Registration is closed for this event");
    }

    const email = parseOrThrow(personEmailSchema, args.email);

    const altcha = await verifyAltchaPayload(ctx, args.altcha);

    if (Result.isFailure(altcha)) throw new ConvexError(altchaRejectionMessage(altcha.failure));

    const submission = await limitPublicSubmission(ctx, event._id);

    if (Result.isFailure(submission)) {
      throw Match.valueTags(submission.failure, {
        PublicSubmissionRateLimitedError: () =>
          new ConvexError(`Too many submissions for this event. ${SHARED_LIMIT_RETRY_ADVICE}`),
      });
    }

    const issued = await issueVerificationCode(ctx, {
      eventId: event._id,
      email,
      requester: args.requester,
    });

    if (Result.isFailure(issued)) {
      throw Match.valueTags(issued.failure, {
        VerificationCodeRateLimitedError: (error) =>
          new ConvexError(verificationCodeRateLimitMessage(error)),
      });
    }

    const { verificationCodeId, code, verificationRequest } = issued.success;

    await ctx.scheduler.runAfter(0, internal.verificationCodeEmail.deliver, {
      verificationCodeId,
      email,
      code,
      eventName: event.name,
      brand: await emailBrandFor(ctx, org),
      contactEmail: event.contactEmail ?? null,
    });

    return { email, verificationRequest };
  },
});

/** Delete expired Verification codes and used Altcha challenges in bounded batches, rescheduling until drained. */
export const sweepExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const [codes, challenges] = await Promise.all([
      ctx.db
        .query("verificationCodes")
        .withIndex("by_expires_at", (q) => q.lt("expiresAt", now))
        .take(SWEEP_BATCH),
      ctx.db
        .query("usedAltchaChallenges")
        .withIndex("by_expires_at", (q) => q.lt("expiresAt", now))
        .take(SWEEP_BATCH),
    ]);

    await Promise.all([
      ...codes.map((code) => ctx.db.delete("verificationCodes", code._id)),
      ...challenges.map((challenge) => ctx.db.delete("usedAltchaChallenges", challenge._id)),
    ]);

    logSweep("Deleted expired verification codes and spam-check challenges", {
      codesDeleted: codes.length,
      challengesDeleted: challenges.length,
    });

    if (codes.length === SWEEP_BATCH || challenges.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.verificationCodes.sweepExpired, {});
    }
  },
});
