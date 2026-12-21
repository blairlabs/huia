"use node";

import { Effect, Match, Result } from "effect";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalAction } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { confirmationResendReservationValidator } from "@/convex/lib/emailSendSeed";
import type { ConfirmationResendReservation } from "@/convex/lib/emailSendSeed";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { findAppUrl } from "@/convex/lib/appUrl";
import { renderCheckoutRefundEmail } from "@/convex/communications/emails/checkoutRefund";
import { renderTicketValidityEmail } from "@/convex/communications/emails/ticketValidity";
import { renderConfirmationEmail } from "@/convex/communications/emails/confirmation";
import {
  renderWaitlistOpenEmail,
  waitlistOpenEmailSubject,
} from "@/convex/communications/emails/waitlistOpen";
import { waitlistEmailReason } from "@/convex/lib/waitlistEmails";
import {
  confirmationFailureMessage,
  confirmationResendAudit,
} from "@/convex/lib/confirmationResends";
import { isEmailConfigured, sendEmail, sendEmailWithAttachments } from "@/convex/lib/resend";
import type { SendEmailError, SendEmailWithAttachmentsError } from "@/convex/lib/resend";
import type { ResendApi } from "@/convex/lib/resendApi";
import { EmailConfigError } from "@/convex/lib/resendErrors";
import { emailSuppressionReason } from "@/convex/tables/communications";
import { casesHandled } from "@/shared/defects";
import {
  buildEventIcs,
  eventCalendarDetails,
  ICS_CONTENT_TYPE,
  icsFilename,
  ticketCalendarUid,
} from "@/shared/event-ics";
import { eventCalendarLinks } from "@/shared/event-calendar-links";

function logScheduledEmailFailure(
  label: string,
  context: Record<string, string>,
  error: SendEmailError,
): void {
  Match.valueTags(error, {
    EmailConfigError: (err) => {
      console.error(label, { ...context, operation: err.operation, reason: err.reason });
    },
    ResendProviderRejectedError: (err) => {
      console.error(label, { ...context, operation: err.operation, reason: err.reason });
    },
  });
}

/**
 * Render and send a Registration confirmation email with an `.ics` calendar attachment when the Event has a start date (or a Ticket-validity notice if restricted), optionally recording a member resend audit entry.
 *
 * @returns `ConfirmationSendResult` on success, `EmailConfigError` when no email transport is configured, `ResendProviderRejectedError` when Resend rejects the email request, or `ResendProviderUnavailableError` when Resend is unreachable, rate-limited, or returns a conflict or server error after retries.
 * @throws Dies with the rejection when a Convex query or mutation it runs rejects.
 */
export const sendConfirmationEmail = Effect.fn("sendConfirmationEmail")(function* (
  ctx: ActionCtx,
  args: {
    accessToken: string;
    resend?: ConfirmationResendReservation;
    audit?: Infer<typeof confirmationResendAudit>;
  },
): Effect.fn.Return<ConfirmationSendResult, SendEmailWithAttachmentsError, ResendApi> {
  const { accessToken, resend, audit } = args;

  if (!isEmailConfigured()) {
    return yield* Effect.fail(
      new EmailConfigError({
        operation: "sendConfirmationEmail",
        reason: "TransportNotConfigured",
        message: "Confirmation email could not be sent because email delivery is not configured.",
      }),
    );
  }

  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.communications.emailData.confirmationData, {
      accessToken,
      resendId: resend?.resendId,
    }),
  );

  if (!data) return { status: "missing" };

  const appUrl = findAppUrl() ?? "";
  const ticketUrl = `${appUrl}/t/${accessToken}`;

  const calendar = data.restriction
    ? null
    : eventCalendarDetails({
        event: data.calendarEvent,
        timeZone: data.timeZone,
        description: ticketUrl,
      });

  const message = yield* Effect.promise(async () =>
    data.restriction
      ? await renderTicketValidityEmail({ ...data, status: data.restriction, ticketUrl })
      : {
          subject: `You're registered for ${data.eventName}`,
          html: await renderConfirmationEmail({
            attendeeName: data.attendeeName,
            eventName: data.eventName,
            brand: data.brand,
            refundPolicyUrl: data.refundPolicyUrl,
            ticketUrl,
            calendarLinks:
              calendar &&
              eventCalendarLinks({
                ...calendar,
                description:
                  data.publicEventSlug === null
                    ? undefined
                    : `${appUrl}/events/${data.publicEventSlug}`,
              }),
          }),
        },
  );

  const sent = yield* sendEmailWithAttachments(
    ctx,
    {
      to: data.attendeeEmail,
      replyTo: data.contactEmail,
      subject: message.subject,
      html: message.html,
      seed: resend
        ? { purpose: "confirmation-resend", ...resend }
        : { purpose: "confirmation", ticketId: data.ticketId },
    },
    calendar === null
      ? []
      : [
          {
            filename: icsFilename(data.eventName),
            contentType: ICS_CONTENT_TYPE,
            text: buildEventIcs({
              uid: ticketCalendarUid(accessToken),
              stampedAt: data.calendarStampedAt,
              ...calendar,
            }),
          },
        ],
  );

  if ("suppressed" in sent) return { status: "suppressed", reason: sent.suppressed };

  if (audit) {
    yield* Effect.promise(() =>
      ctx.runMutation(internal.lib.confirmationResends.recordMemberResend, { audit }),
    );
  }

  return { status: "sent", handoff: sent.handoff };
});

const emailHandoffValidator = v.union(v.literal("queued"), v.literal("sent"));

const sendConfirmationResultValidator = v.union(
  v.object({ kind: v.literal("sent"), handoff: emailHandoffValidator }),
  v.object({ kind: v.literal("missing") }),
  v.object({ kind: v.literal("suppressed"), reason: emailSuppressionReason }),
  v.object({ kind: v.literal("not-configured") }),
  v.object({ kind: v.literal("rejected") }),
  v.object({ kind: v.literal("unavailable") }),
);

async function runSendConfirmation(
  ctx: ActionCtx,
  args: {
    accessToken: string;
    resend?: ConfirmationResendReservation;
    audit?: Infer<typeof confirmationResendAudit>;
  },
): Promise<Infer<typeof sendConfirmationResultValidator>> {
  return await runConvexAction(
    Effect.map(
      sendConfirmationEmail(ctx, args),
      (outcome): Infer<typeof sendConfirmationResultValidator> => {
        switch (outcome.status) {
          case "sent":
            return { kind: "sent" as const, handoff: outcome.handoff };
          case "missing":
            return { kind: "missing" as const };
          case "suppressed":
            return { kind: "suppressed" as const, reason: outcome.reason };
          default:
            return casesHandled(outcome, "Unknown confirmation send status");
        }
      },
    ),
    Match.valueTags({
      EmailConfigError: (err) => {
        console.error(
          "Confirmation email could not be sent. Check the logged reason, then resend it from the participant's registration.",
          {
            operation: err.operation,
            reason: err.reason,
          },
        );

        return { kind: "not-configured" as const };
      },
      ResendProviderRejectedError: (err) => {
        console.error(
          "Confirmation email could not be sent. Check the logged reason, then resend it from the participant's registration.",
          {
            operation: err.operation,
            reason: err.reason,
            status: err.status,
          },
        );

        return { kind: "rejected" as const };
      },
      ResendProviderUnavailableError: (err) => {
        console.error(
          "Confirmation email delivery is unconfirmed because Resend was unavailable. The idempotencyKey names the ticket or resend reservation: check Resend for an email to that participant before resending from their registration.",
          {
            operation: err.operation,
            reason: err.reason,
            status: err.status,
            idempotencyKey: err.idempotencyKey,
          },
        );

        return { kind: "unavailable" as const };
      },
    }),
  );
}

/** Internal action wrapper that sends a Registration confirmation email via `sendConfirmationEmail`. */
export const sendConfirmation = internalAction({
  args: {
    accessToken: v.string(),
    resend: v.optional(confirmationResendReservationValidator),
    audit: v.optional(confirmationResendAudit),
  },
  returns: sendConfirmationResultValidator,
  handler: async (ctx, args) => await runSendConfirmation(ctx, args),
});

/** Scheduled internal action that sends an initial Registration confirmation email and fails the job with a safe error when delivery fails. */
export const sendScheduledConfirmation = internalAction({
  args: { accessToken: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const outcome = await runSendConfirmation(ctx, args);

    switch (outcome.kind) {
      case "sent":
      case "missing":
      case "suppressed":
        return null;
      case "not-configured":
      case "rejected":
      case "unavailable":
        throw new ConvexError(confirmationFailureMessage(outcome.kind));
      default:
        return casesHandled(outcome, "Unknown confirmation email outcome");
    }
  },
});

/** Render and queue a Waitlist opening email for `entryId`, releasing or failing the queued notification if the entry is stale or email delivery is unavailable. */
export const sendWaitlistOpen = internalAction({
  args: {
    entryId: v.id("waitlistEntries"),
    reason: waitlistEmailReason,
    notificationQueuedAt: v.optional(v.number()),
  },
  handler: async (ctx, { entryId, reason, notificationQueuedAt }) => {
    const data = await ctx.runQuery(internal.communications.emailData.waitlistOpenData, {
      entryId,
      notificationQueuedAt,
    });

    if (!data) {
      await ctx.runMutation(internal.waitlist.releaseQueuedNotification, {
        entryId,
        notificationQueuedAt,
      });

      return;
    }

    if (!isEmailConfigured()) {
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        notificationQueuedAt: data.notificationQueuedAt,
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
        brand: data.brand,
        registrationUrl,
      });

      await ctx.runMutation(internal.waitlist.queueWaitlistOpenEmail, {
        entryId,
        email: data.recipientEmail,
        notificationQueuedAt: data.notificationQueuedAt,
        recipientName: data.recipientName,
        replyTo: data.contactEmail,
        subject: waitlistOpenEmailSubject(reason, data.eventName),
        html,
      });
    } catch (defect) {
      console.error("Waitlist open email could not be queued", { entryId, err: defect });
      await ctx.runMutation(internal.waitlist.markNotificationFailed, {
        entryId,
        notificationQueuedAt: data.notificationQueuedAt,
        error: "Email could not be queued",
      });

      throw defect;
    }
  },
});

/** Send a Ticket status update email (`active`, `suspended`, or `void`) for the Ticket identified by `accessToken`. */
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

    const sent = await sendEmail(ctx, {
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

    if (Result.isFailure(sent)) {
      logScheduledEmailFailure(
        "Ticket validity email could not be queued. Tell the participant about their ticket's status directly.",
        { ticketId: data.ticketId, status: args.status },
        sent.failure,
      );
    }

    return null;
  },
});

/** Send a payment refund or refund-failure notification email for a Checkout. */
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

    const sent = await sendEmail(ctx, {
      to: data.attendeeEmail,
      replyTo: data.contactEmail,
      ...message,
      seed: { purpose: "checkout-refund", checkoutId: args.checkoutId, outcome: args.outcome },
    });

    if (Result.isFailure(sent)) {
      logScheduledEmailFailure(
        "Checkout refund email could not be queued. Tell the participant about their refund directly.",
        { checkoutId: args.checkoutId, outcome: args.outcome },
        sent.failure,
      );
    }

    return null;
  },
});
