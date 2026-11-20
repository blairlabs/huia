import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation, mutation } from "@/convex/_generated/server";
import { createAltchaChallenge, verifyAltchaPayload } from "@/convex/lib/altcha";
import { findEmailSuppression } from "@/convex/lib/emailSuppressions";
import { requirePublicEventBySlug } from "@/convex/lib/events";
import { limitPublicSubmission } from "@/convex/lib/publicSubmissions";
import { issueVerificationCode } from "@/convex/lib/verificationCodes";
import { canJoinWaitlist } from "@/convex/lib/waitlistEmails";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { isAcceptingRegistrations } from "@/shared/event-status";
import { personEmailSchema } from "@/shared/person";

const SWEEP_BATCH = 200;

// eslint-disable-next-line @convex-dev/require-access-control -- Anyone filling in a public form needs a proof-of-work challenge.
export const altchaChallenge = mutation({
  args: {},
  handler: async (ctx) => await createAltchaChallenge(ctx),
});

export const issue = internalMutation({
  args: { eventSlug: v.string(), email: v.string(), altcha: v.string() },
  handler: async (ctx, args) => {
    const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isAcceptingRegistrations(event.status) && !canJoinWaitlist(event)) {
      throw new ConvexError("Registration is closed for this event");
    }

    const email = parseOrThrow(personEmailSchema, args.email);

    if (await findEmailSuppression(ctx, email)) {
      throw new ConvexError("We can't send email to this address. Use another email.");
    }

    await verifyAltchaPayload(ctx, args.altcha);
    await limitPublicSubmission(ctx, event._id);

    const issued = await issueVerificationCode(ctx, { eventId: event._id, email });

    return {
      ...issued,
      email,
      eventName: event.name,
      orgName: org.name,
      contactEmail: event.contactEmail ?? null,
    };
  },
});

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
