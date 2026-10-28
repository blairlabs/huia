"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { findAppUrl } from "./lib/appUrl";
import { renderConfirmationEmail } from "./emails/confirmation";
import { renderWaitlistOpenEmail } from "./emails/waitlistOpen";
import { isEmailConfigured, sendEmail } from "./lib/resend";

function formatRecipient(name: string, email: string): string {
  const safeName = name.replaceAll(/[\r\n"<>]/g, "").trim();

  return safeName ? `${safeName} <${email}>` : email;
}

// Renders the confirmation email (React Email needs Node) and sends it.
export const sendConfirmation = internalAction({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    if (!isEmailConfigured()) return;

    const data = await ctx.runQuery(internal.emailData.confirmationData, {
      accessToken,
    });

    if (!data) return;

    const appUrl = findAppUrl() ?? "";
    const ticketUrl = `${appUrl}/t/${accessToken}`;

    const html = await renderConfirmationEmail({
      attendeeName: data.attendeeName,
      eventName: data.eventName,
      orgName: data.orgName,
      ticketUrl,
    });

    await sendEmail(ctx, {
      to: data.attendeeEmail,
      replyTo: data.contactEmail,
      subject: `You're registered for ${data.eventName}`,
      html,
      idempotencyKey: `confirmation:${accessToken}`,
    });
  },
});

// Renders the "registration is open" email and queues it through
// waitlist.queueWaitlistOpenEmail, which re-checks the entry and sends it in
// one transaction.
export const sendWaitlistOpen = internalAction({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const data = await ctx.runQuery(internal.emailData.waitlistOpenData, { entryId });

    if (!data) {
      await ctx.runMutation(internal.waitlist.releaseQueuedNotification, { entryId });

      return;
    }

    if (!isEmailConfigured()) {
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        error: "Email delivery is not configured",
      });

      return;
    }

    try {
      const appUrl = findAppUrl() ?? "";
      const registrationUrl = `${appUrl}/events/${data.eventSlug}/register`;

      const html = await renderWaitlistOpenEmail({
        recipientName: data.recipientName,
        eventName: data.eventName,
        orgName: data.orgName,
        registrationUrl,
      });

      await ctx.runMutation(internal.waitlist.queueWaitlistOpenEmail, {
        entryId,
        email: data.recipientEmail,
        notificationQueuedAt: data.notificationQueuedAt,
        to: formatRecipient(data.recipientName, data.recipientEmail),
        replyTo: data.contactEmail,
        subject: `Registration is open for ${data.eventName}`,
        html,
      });
    } catch (err) {
      console.error("Waitlist open email could not be queued", { entryId, err });
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        error: err instanceof Error ? err.message : "Email could not be queued",
      });
    }
  },
});
