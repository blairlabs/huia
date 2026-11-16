"use node";

import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { action } from "@/convex/_generated/server";
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { VERIFICATION_CODE_TTL_MS } from "@/shared/verification-code";

// eslint-disable-next-line @convex-dev/require-access-control -- Anyone may ask for a Verification code; internal.verificationCodes.issue checks the spam check and rate limits.
export const send = action({
  args: { eventSlug: v.string(), email: v.string(), altcha: v.string() },
  handler: async (ctx, args): Promise<{ email: string }> => {
    if (!isEmailConfigured()) throw new ConvexError("Email delivery is not configured");

    const issued = await ctx.runMutation(internal.verificationCodes.issue, args);

    const sent = await sendEmail(ctx, {
      to: issued.email,
      replyTo: issued.contactEmail,
      subject: verificationCodeEmailSubject(issued.code, issued.eventName),
      html: await renderVerificationCodeEmail({
        code: issued.code,
        eventName: issued.eventName,
        orgName: issued.orgName,
        expiresInMinutes: VERIFICATION_CODE_TTL_MS / 60_000,
      }),
      seed: { purpose: "verification-code", verificationCodeId: issued.verificationCodeId },
    });

    if ("suppressed" in sent) throw new ConvexError(emailSuppressionMessage(sent.suppressed));

    return { email: issued.email };
  },
});
