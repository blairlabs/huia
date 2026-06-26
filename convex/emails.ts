"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { renderConfirmationEmail } from "./emails/confirmation";
import {
  getEmailFromAddress,
  getResendClient,
  sendEmailWithRetry,
  sendResendEmail,
} from "./lib/resendSend";

export const sendConfirmation = internalAction({
  args: {
    accessToken: v.string(),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, { accessToken, attempt = 0 }) => {
    const data = await ctx.runQuery(internal.emailData.confirmationData, {
      accessToken,
    });
    if (!data) return;

    const appUrl = process.env.APP_URL ?? "";
    const ticketUrl = `${appUrl}/t/${accessToken}`;

    const html = await renderConfirmationEmail({
      attendeeName: data.attendeeName,
      eventName: data.eventName,
      orgName: data.orgName,
      ticketUrl,
    });

    await sendEmailWithRetry({
      ctx,
      attempt,
      label: "Confirmation email",
      logContext: { accessToken },
      onRetry: (nextAttempt, delayMs) =>
        ctx.scheduler.runAfter(delayMs, internal.emails.sendConfirmation, {
          accessToken,
          attempt: nextAttempt,
        }),
      send: async () => {
        const resend = getResendClient();
        if (!resend) return;
        await sendResendEmail(resend, {
          from: getEmailFromAddress(),
          to: data.attendeeEmail,
          replyTo: data.contactEmail ?? undefined,
          subject: `You're registered for ${data.eventName}`,
          html,
        });
      },
    });
  },
});
