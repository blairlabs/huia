"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { renderConfirmationEmail } from "./emails/confirmation";
import { renderWaitlistOpenEmail } from "./emails/waitlist-open";
import {
  EMAIL_MAX_ATTEMPTS,
  getEmailFromAddress,
  getResendClient,
  sendEmailWithRetry,
  sendResendEmail,
} from "./lib/resendSend";

function formatRecipient(name: string, email: string): string {
  const safeName = name.replace(/[\r\n"<>]/g, "").trim();
  return safeName ? `${safeName} <${email}>` : email;
}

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

export const sendWaitlistOpen = internalAction({
  args: {
    entryId: v.id("waitlistEntries"),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, { entryId, attempt = 0 }) => {
    const data = await ctx.runQuery(internal.emailData.waitlistOpenData, { entryId });
    if (!data) {
      await ctx.runMutation(internal.waitlist.releaseQueuedNotification, { entryId });
      return;
    }

    const resend = getResendClient();
    if (!resend) {
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        error: "Email delivery is not configured",
      });
      return;
    }

    const appUrl = process.env.APP_URL ?? "";
    const registrationUrl = `${appUrl}/${data.orgSlug}/${data.eventSlug}/register`;
    const html = await renderWaitlistOpenEmail({
      recipientName: data.recipientName,
      eventName: data.eventName,
      orgName: data.orgName,
      registrationUrl,
    });

    let sent = false;
    await sendEmailWithRetry({
      ctx,
      attempt,
      label: "Waitlist open email",
      logContext: { entryId },
      onRetry: (nextAttempt, delayMs) =>
        ctx.scheduler.runAfter(delayMs, internal.emails.sendWaitlistOpen, {
          entryId,
          attempt: nextAttempt,
        }),
      send: async () => {
        await sendResendEmail(resend, {
          from: getEmailFromAddress(),
          to: formatRecipient(data.recipientName, data.recipientEmail),
          replyTo: data.contactEmail ?? undefined,
          subject: `Registration is open for ${data.eventName}`,
          html,
        });
        sent = true;
      },
    });

    if (sent) {
      await ctx.runMutation(internal.waitlist.markNotified, {
        entryId,
        email: data.recipientEmail,
      });
    } else if (attempt + 1 >= EMAIL_MAX_ATTEMPTS) {
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        error: "Email failed after retries",
      });
    }
  },
});
