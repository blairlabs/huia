"use node";

import { v } from "convex/values";
import { Resend } from "resend";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { renderConfirmationEmail } from "./emails/confirmation";

/**
 * Sends the post-registration confirmation email with a link to the
 * attendee's ticket page. Runs in the Node runtime (Resend + React Email).
 */
export const sendConfirmation = internalAction({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }) => {
    const data = await ctx.runQuery(internal.emailData.confirmationData, {
      accessToken,
    });
    if (!data) return;

    const appUrl = process.env.APP_URL ?? "";
    const ticketUrl = `${appUrl}/t/${accessToken}`;
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM ?? "tickets@events.local";

    const html = await renderConfirmationEmail({
      attendeeName: data.attendeeName,
      eventName: data.eventName,
      orgName: data.orgName,
      ticketUrl,
    });

    if (!apiKey) {
      console.warn("RESEND_API_KEY not set; skipping confirmation email");
      return;
    }
    const resend = new Resend(apiKey);
    await resend.emails.send({
      from,
      to: data.attendeeEmail,
      replyTo: data.contactEmail ?? undefined,
      subject: `You're registered for ${data.eventName}`,
      html,
    });
  },
});
