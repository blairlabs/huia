"use node";

import { v } from "convex/values";
import { internalAction } from "@/convex/_generated/server";
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import { sendEmail } from "@/convex/lib/resend";
import { VERIFICATION_CODE_TTL_MS } from "@/shared/verification-code";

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
    await sendEmail(ctx, {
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
  },
});
