"use node";

import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import { ConvexError, v } from "convex/values";
import type { Infer, ObjectType } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalAction } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import {
  confirmationResendReservationValidator,
  emailIdempotencyKey,
} from "@/convex/lib/emailSendSeed";
import type { ConfirmationResendReservation, EmailSendSeed } from "@/convex/lib/emailSendSeed";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { getAppUrl } from "@/convex/lib/appUrl";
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
import { isEmailConfigured, queueEmail, sendEmailWithAttachments } from "@/convex/lib/resend";
import type {
  SendEmailError,
  SendEmailResult,
  SendEmailWithAttachmentsError,
} from "@/convex/lib/resend";
import type { ResendApi } from "@/convex/lib/resendApi";
import { EmailConfigError } from "@/convex/lib/resendErrors";
import { emailSuppressionReason } from "@/convex/tables/communications";
import { casesHandled } from "@/shared/defects";
import { annotateLogFields } from "@/shared/effect-line-logger";
import { errorLogFields } from "@/shared/error-log-fields";
import {
  buildEventIcs,
  eventCalendarDetails,
  ICS_CONTENT_TYPE,
  icsFilename,
  ticketCalendarUid,
} from "@/shared/event-ics";
import { eventCalendarLinks } from "@/shared/event-calendar-links";
import { formatEventSchedule } from "@/shared/event-schedule";
import type { LogFields } from "@/shared/log-line";
import type { WaitlistNotificationFailure } from "@/shared/waitlist-notification-failure";

function logScheduledEmailFailure(
  label: string,
  { operation, reason }: SendEmailError,
): Effect.Effect<void> {
  return Effect.logError(label, { operation, reason } satisfies LogFields);
}

/** Logs an email skipped for a Suppressed address, for a send whose outcome nobody sees. */
function logSuppressedEmail(label: string, sent: SendEmailResult): Effect.Effect<void> {
  return "suppressed" in sent
    ? Effect.logError(label, { reason: sent.suppressed } satisfies LogFields)
    : Effect.void;
}

/** Reads the app's base URL for an email's links. Without one the email still goes out, with links that do not work, so that is logged. */
function emailLinkBase(): Effect.Effect<string> {
  return Effect.fromResult(getAppUrl()).pipe(
    Effect.catch(({ reason }) =>
      Effect.logError(
        "The links in an email do not work because APP_URL is not set. Set it on Convex to the app's public URL.",
        { reason } satisfies LogFields,
      ).pipe(Effect.as("")),
    ),
  );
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

  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.communications.emailData.confirmationData, {
      accessToken,
      resendId: resend?.resendId,
    }),
  );

  const seed: EmailSendSeed | null = resend
    ? { purpose: "confirmation-resend", ...resend }
    : data && { purpose: "confirmation", ticketId: data.ticketId };

  if (!isEmailConfigured()) {
    return yield* new EmailConfigError({
      operation: "sendConfirmationEmail",
      reason: "TransportNotConfigured",
      idempotencyKey: seed ? emailIdempotencyKey(seed) : undefined,
      message: "Confirmation email could not be sent because email delivery is not configured.",
    });
  }

  if (!data || !seed) return { status: "missing" };

  const appUrl = yield* emailLinkBase().pipe(annotateLogFields({ ticketId: data.ticketId }));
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
            when: formatEventSchedule(data.calendarEvent),
            where: data.calendarEvent.location ?? null,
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
      seed,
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

  if (!resend) {
    yield* logSuppressedEmail(
      "Confirmation email was not sent because the address bounced or marked an earlier email as spam. Contact the participant directly about their registration.",
      sent,
    ).pipe(annotateLogFields({ ticketId: data.ticketId }));
  }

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

function logConfirmationFailure(error: SendEmailWithAttachmentsError): Effect.Effect<void> {
  const notSent =
    "Confirmation email could not be sent. The idempotencyKey names the ticket or resend reservation: check the logged reason, then resend it from that participant's registration.";

  return Match.valueTags(error, {
    EmailConfigError: ({ operation, reason, idempotencyKey }) =>
      Effect.logError(notSent, { operation, reason, idempotencyKey } satisfies LogFields),
    ResendProviderRejectedError: ({ operation, reason, status, idempotencyKey }) =>
      Effect.logError(notSent, { operation, reason, status, idempotencyKey } satisfies LogFields),
    ResendProviderUnavailableError: ({ operation, reason, status, idempotencyKey }) =>
      Effect.logError(
        "Confirmation email delivery is unconfirmed because Resend was unavailable. The idempotencyKey names the ticket or resend reservation: check Resend for an email to that participant before resending from their registration.",
        { operation, reason, status, idempotencyKey } satisfies LogFields,
      ),
  });
}

function confirmationFailureOutcome(
  error: SendEmailWithAttachmentsError,
): Infer<typeof sendConfirmationResultValidator> {
  return Match.valueTags(error, {
    EmailConfigError: () => ({ kind: "not-configured" as const }),
    ResendProviderRejectedError: () => ({ kind: "rejected" as const }),
    ResendProviderUnavailableError: () => ({ kind: "unavailable" as const }),
  });
}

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
    ).pipe(
      Effect.catch((cause) =>
        Effect.as(logConfirmationFailure(cause), confirmationFailureOutcome(cause)),
      ),
    ),
    casesHandled,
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

const sendWaitlistOpenEmail = Effect.fn("sendWaitlistOpenEmail")(
  function* (
    ctx: ActionCtx,
    args: {
      entryId: Id<"waitlistEntries">;
      reason: Infer<typeof waitlistEmailReason>;
      notificationQueuedAt: number;
    },
  ): Effect.fn.Return<void> {
    const { entryId, reason, notificationQueuedAt } = args;

    const data = yield* Effect.promise(() =>
      ctx.runQuery(internal.communications.emailData.waitlistOpenData, {
        entryId,
        notificationQueuedAt,
      }),
    );

    if (!data) {
      yield* Effect.promise(() =>
        ctx.runMutation(internal.waitlist.releaseQueuedNotification, {
          entryId,
          notificationQueuedAt,
        }),
      );

      return;
    }

    const markFailed = (failure: WaitlistNotificationFailure) =>
      Effect.promise(() =>
        ctx.runMutation(internal.waitlist.markNotificationFailed, {
          entryId,
          notificationQueuedAt: data.notificationQueuedAt,
          failure,
        }),
      );

    if (!isEmailConfigured()) {
      yield* Effect.logError(
        "Waitlist open email was not sent because email delivery is not configured. Set RESEND_API_KEY on Convex.",
      );
      yield* markFailed({ reason: "email-not-configured" });

      return;
    }

    const appUrl = yield* emailLinkBase();

    yield* Effect.promise(async () => {
      const html = await renderWaitlistOpenEmail({
        reason,
        recipientName: data.recipientName,
        eventName: data.eventName,
        brand: data.brand,
        registrationUrl: `${appUrl}/events/${data.eventSlug}/register`,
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
    }).pipe(
      Effect.tapDefect((defect) =>
        Effect.logError("Waitlist open email could not be queued", errorLogFields(defect)).pipe(
          Effect.andThen(markFailed({ reason: "email-not-queued" })),
        ),
      ),
    );
  },
  (program, _ctx, { entryId }) => program.pipe(annotateLogFields({ entryId })),
);

/**
 * Render and queue a Waitlist opening email for `entryId`, releasing or failing the queued notification if the entry is stale or email delivery is unavailable.
 *
 * @throws The defect, after marking the notification failed, when the email cannot be rendered or queued.
 */
export const sendWaitlistOpen = internalAction({
  args: {
    entryId: v.id("waitlistEntries"),
    reason: waitlistEmailReason,
    notificationQueuedAt: v.number(),
  },
  handler: async (ctx, args) => {
    await runConvexAction(sendWaitlistOpenEmail(ctx, args), casesHandled);
  },
});

const ticketValidityEmailArgs = {
  accessToken: v.string(),
  status: v.union(v.literal("active"), v.literal("suspended"), v.literal("void")),
  transitionId: v.string(),
};

const sendTicketValidityEmail = Effect.fn("sendTicketValidityEmail")(function* (
  ctx: ActionCtx,
  args: ObjectType<typeof ticketValidityEmailArgs>,
): Effect.fn.Return<null> {
  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.communications.emailData.confirmationData, {
      accessToken: args.accessToken,
    }),
  );

  if (!data) return null;

  const appUrl = yield* emailLinkBase().pipe(annotateLogFields({ ticketId: data.ticketId }));

  const message = yield* Effect.promise(() =>
    renderTicketValidityEmail({
      ...data,
      status: args.status,
      ticketUrl: `${appUrl}/t/${args.accessToken}`,
    }),
  );

  yield* queueEmail(ctx, {
    to: data.attendeeEmail,
    replyTo: data.contactEmail,
    subject: message.subject,
    html: message.html,
    seed: {
      purpose: "ticket-validity",
      ticketId: data.ticketId,
      transitionId: args.transitionId,
    },
  }).pipe(
    Effect.flatMap((sent) =>
      logSuppressedEmail(
        "Ticket validity email was not sent because the address bounced or marked an earlier email as spam. Tell the participant about their ticket's status directly.",
        sent,
      ),
    ),
    Effect.catch((cause) =>
      logScheduledEmailFailure(
        "Ticket validity email could not be queued. Tell the participant about their ticket's status directly.",
        cause,
      ),
    ),
    annotateLogFields({ ticketId: data.ticketId, ticketStatus: args.status }),
  );

  return null;
});

/** Send a Ticket status update email (`active`, `suspended`, or `void`) for the Ticket identified by `accessToken`. A send that email delivery refuses is logged and ends the action. */
export const sendTicketValidity = internalAction({
  args: ticketValidityEmailArgs,
  returns: v.null(),
  handler: async (ctx, args) =>
    await runConvexAction(sendTicketValidityEmail(ctx, args), casesHandled),
});

const checkoutRefundEmailArgs = {
  checkoutId: v.id("checkoutSessions"),
  outcome: v.union(v.literal("refunded"), v.literal("refund_failed")),
};

const sendCheckoutRefundEmail = Effect.fn("sendCheckoutRefundEmail")(function* (
  ctx: ActionCtx,
  { checkoutId, outcome }: ObjectType<typeof checkoutRefundEmailArgs>,
): Effect.fn.Return<null> {
  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.communications.emailData.checkoutRefundData, { checkoutId }),
  );

  if (!data) return null;

  const message = yield* Effect.promise(() => renderCheckoutRefundEmail({ ...data, outcome }));

  yield* queueEmail(ctx, {
    to: data.attendeeEmail,
    replyTo: data.contactEmail,
    ...message,
    seed: { purpose: "checkout-refund", checkoutId, outcome },
  }).pipe(
    Effect.flatMap((sent) =>
      logSuppressedEmail(
        "Checkout refund email was not sent because the address bounced or marked an earlier email as spam. Tell the participant about their refund directly.",
        sent,
      ),
    ),
    Effect.catch((cause) =>
      logScheduledEmailFailure(
        "Checkout refund email could not be queued. Tell the participant about their refund directly.",
        cause,
      ),
    ),
    annotateLogFields({ checkoutId, outcome }),
  );

  return null;
});

/** Send a payment refund or refund-failure notification email for a Checkout. A send that email delivery refuses is logged and ends the action. */
export const sendCheckoutRefund = internalAction({
  args: checkoutRefundEmailArgs,
  returns: v.null(),
  handler: async (ctx, args) =>
    await runConvexAction(sendCheckoutRefundEmail(ctx, args), casesHandled),
});
