"use node";

import { Effect } from "effect";
import { v } from "convex/values";
import { internalAction } from "@/convex/_generated/server";
import {
  renderVerificationCodeEmail,
  verificationCodeEmailSubject,
} from "@/convex/communications/emails/verificationCode";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import { queueEmail } from "@/convex/lib/resend";
import { casesHandled } from "@/shared/defects";
import type { LogFields } from "@/shared/log-line";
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
    await runConvexAction(
      Effect.promise(() =>
        renderVerificationCodeEmail({
          code: args.code,
          eventName: args.eventName,
          brand: args.brand,
          expiresInMinutes: VERIFICATION_CODE_TTL_MS / 60_000,
        }),
      ).pipe(
        Effect.flatMap((html) =>
          queueEmail(ctx, {
            to: args.email,
            replyTo: args.contactEmail,
            subject: verificationCodeEmailSubject(args.code, args.eventName),
            html,
            seed: { purpose: "verification-code", verificationCodeId: args.verificationCodeId },
          }),
        ),
        Effect.flatMap((sent) =>
          "suppressed" in sent
            ? Effect.logInfo(
                "Verification code email was not sent because the address bounced or marked an earlier email as spam. The visitor needs to use another email address.",
                {
                  verificationCodeId: args.verificationCodeId,
                  reason: sent.suppressed,
                } satisfies LogFields,
              )
            : Effect.void,
        ),
        Effect.catch(({ operation, reason }) =>
          Effect.logError("Verification code email could not be queued", {
            verificationCodeId: args.verificationCodeId,
            operation,
            reason,
          } satisfies LogFields),
        ),
      ),
      casesHandled,
    );
  },
});
