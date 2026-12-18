import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import { publicMutation } from "@/convex/lib/functions";
import { createAltchaChallenge, verifyAltchaPayload } from "@/convex/lib/altcha";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { requirePublicEventBySlug } from "@/convex/lib/events";
import { limitPublicSubmission } from "@/convex/lib/publicSubmissions";
import { issueVerificationCode, spendVerificationAttempt } from "@/convex/lib/verificationCodes";
import { canJoinWaitlist } from "@/convex/lib/waitlistEmails";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { isOpenStatus } from "@/shared/event-status";
import { personEmailSchema } from "@/shared/person";

const SWEEP_BATCH = 200;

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

/** Issue a single-use Verification code for a public Event submission and schedule its delivery email. */
export const issue = internalMutation({
  args: {
    eventSlug: v.string(),
    email: v.string(),
    altcha: v.string(),
    requester: v.string(),
  },
  handler: async (ctx, args) => {
    const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isOpenStatus(event.status) && !canJoinWaitlist(event)) {
      throw new ConvexError("Registration is closed for this event");
    }

    const email = parseOrThrow(personEmailSchema, args.email);

    await verifyAltchaPayload(ctx, args.altcha);
    await limitPublicSubmission(ctx, event._id);

    const { verificationCodeId, code, verificationRequest } = await issueVerificationCode(ctx, {
      eventId: event._id,
      email,
      requester: args.requester,
    });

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

    if (codes.length === SWEEP_BATCH || challenges.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.verificationCodes.sweepExpired, {});
    }
  },
});
