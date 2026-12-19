"use node";

import { Match, Result } from "effect";
import { v } from "convex/values";
import { internalAction } from "@/convex/_generated/server";
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import { sendEmail } from "@/convex/lib/resend";
import { VERIFICATION_CODE_TTL_MS } from "@/shared/verification-code";

/** Internal Node action that renders and sends a 6-digit Verification code email for an Event with Organisation Branding and reply-to contact. */
export const deliver = internalAction({
  args: {
    verificationCodeId: v.id("verificationCodes"),
    email: v.string(),
    code: v.string(),
    eventName: v.string(),
    brand: emailBrandValidator,
    contactEmail: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const sent = await sendEmail(ctx, {
      to: args.email,
      replyTo: args.contactEmail,
      subject: verificationCodeEmailSubject(args.code, args.eventName),
      html: await renderVerificationCodeEmail({
        code: args.code,
        eventName: args.eventName,
        brand: args.brand,
        expiresInMinutes: VERIFICATION_CODE_TTL_MS / 60_000,
      }),
      seed: { purpose: "verification-code", verificationCodeId: args.verificationCodeId },
    });

    if (Result.isFailure(sent)) {
      Match.valueTags(sent.failure, {
        EmailConfigError: (error) => {
          console.error("Verification code email could not be queued", {
            verificationCodeId: args.verificationCodeId,
            operation: error.operation,
            reason: error.reason,
          });
        },
        ResendProviderRejectedError: (error) => {
          console.error("Verification code email could not be queued", {
            verificationCodeId: args.verificationCodeId,
            operation: error.operation,
            reason: error.reason,
          });
        },
      });
    }
  },
});
