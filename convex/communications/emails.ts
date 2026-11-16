"use node";

import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalAction } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import {
  confirmationResendReservationValidator,
  type ConfirmationResendReservation,
} from "@/convex/lib/emailSendSeed";
import { findAppUrl } from "@/convex/lib/appUrl";
import { renderCheckoutRefundEmail } from "@/convex/communications/emails/checkoutRefund";
import { renderTicketValidityEmail } from "@/convex/communications/emails/ticketValidity";
import { renderConfirmationEmail } from "@/convex/communications/emails/confirmation";
import {
  renderWaitlistOpenEmail,
  waitlistOpenEmailSubject,
} from "@/convex/communications/emails/waitlistOpen";
import { waitlistEmailReason } from "@/convex/lib/waitlistEmails";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";

function formatRecipient(name: string, email: string): string {
  const safeName = name.replaceAll(/[\r\n"<>]/g, "").trim();

  return safeName ? `${safeName} <${email}>` : email;
}

export async function sendConfirmationEmail(
  ctx: ActionCtx,
  args: { accessToken: string; resend?: ConfirmationResendReservation },
): Promise<ConfirmationSendResult> {
  const { accessToken, resend } = args;

  if (!isEmailConfigured()) throw new Error("RESEND_API_KEY is not configured");

  const data = await ctx.runQuery(internal.communications.emailData.confirmationData, {
    accessToken,
  });

  if (!data) return { status: "missing" };

  const appUrl = findAppUrl() ?? "";
  const ticketUrl = `${appUrl}/t/${accessToken}`;

  const message = data.restriction
    ? await renderTicketValidityEmail({ ...data, status: data.restriction, ticketUrl })
    : {
        subject: `You're registered for ${data.eventName}`,
        html: await renderConfirmationEmail({
          attendeeName: data.attendeeName,
          eventName: data.eventName,
          orgName: data.orgName,
          refundPolicyUrl: data.refundPolicyUrl,
          ticketUrl,
        }),
      };

  const sent = await sendEmail(ctx, {
    to: data.attendeeEmail,
    replyTo: data.contactEmail,
    subject: message.subject,
    html: message.html,
    seed: resend
      ? { purpose: "confirmation-resend", ...resend }
      : { purpose: "confirmation", ticketId: data.ticketId },
  });

  if ("suppressed" in sent) return { status: "suppressed", reason: sent.suppressed };

  return { status: "sent" };
}

export const sendConfirmation = internalAction({
  args: { accessToken: v.string(), resend: v.optional(confirmationResendReservationValidator) },
  handler: async (ctx, args) => await sendConfirmationEmail(ctx, args),
});

export const sendWaitlistOpen = internalAction({
  args: { entryId: v.id("waitlistEntries"), reason: waitlistEmailReason },
  handler: async (ctx, { entryId, reason }) => {
    const data = await ctx.runQuery(internal.communications.emailData.waitlistOpenData, {
      entryId,
    });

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
        reason,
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
        subject: waitlistOpenEmailSubject(reason, data.eventName),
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

export const sendTicketValidity = internalAction({
  args: {
    accessToken: v.string(),
    status: v.union(v.literal("active"), v.literal("suspended"), v.literal("void")),
    transitionId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.communications.emailData.confirmationData, {
      accessToken: args.accessToken,
    });

    if (!data) return null;

    const message = await renderTicketValidityEmail({
      ...data,
      status: args.status,
      ticketUrl: `${findAppUrl() ?? ""}/t/${args.accessToken}`,
    });

    await sendEmail(ctx, {
      to: data.attendeeEmail,
      replyTo: data.contactEmail,
      subject: message.subject,
      html: message.html,
      seed: {
        purpose: "ticket-validity",
        ticketId: data.ticketId,
        transitionId: args.transitionId,
      },
    });

    return null;
  },
});

export const sendCheckoutRefund = internalAction({
  args: {
    checkoutId: v.id("checkoutSessions"),
    outcome: v.union(v.literal("refunded"), v.literal("refund_failed")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const data = await ctx.runQuery(internal.communications.emailData.checkoutRefundData, {
      checkoutId: args.checkoutId,
    });

    if (!data) return null;
    const message = await renderCheckoutRefundEmail({ ...data, outcome: args.outcome });
    await sendEmail(ctx, {
      to: data.attendeeEmail,
      replyTo: data.contactEmail,
      ...message,
      seed: { purpose: "checkout-refund", checkoutId: args.checkoutId, outcome: args.outcome },
    });

    return null;
  },
});
