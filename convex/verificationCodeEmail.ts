"use node";

import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { action, type ActionCtx } from "@/convex/_generated/server";
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { VERIFICATION_CODE_TTL_MS } from "@/shared/verification-code";

async function requireVerificationIssue(
  ctx: ActionCtx,
  args: { eventSlug: string; email: string; altcha: string },
) {
  if (!isEmailConfigured()) throw new ConvexError("Email delivery is not configured");

  return await ctx.runMutation(internal.verificationCodes.issue, args);
}

export const send = action({
  args: { eventSlug: v.string(), email: v.string(), altcha: v.string() },
  handler: async (ctx, args): Promise<{ email: string }> => {
    const issued = await requireVerificationIssue(ctx, args);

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
