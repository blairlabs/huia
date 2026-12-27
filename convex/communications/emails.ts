"use node";

import type * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import * as Random from "effect/Random";
import { ConvexError, v } from "convex/values";
import type { Infer, ObjectType } from "convex/values";
import type { FunctionArgs } from "convex/server";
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
import { HAND_OFF_MAX_EMAILS } from "@/convex/communications/campaignHandOff";
import { notificationBatchSend, waitlistEmailReason } from "@/convex/lib/waitlistEmails";
import { retryRefusedMutation, retryWriteConflicts } from "@/convex/lib/writeConflicts";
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
import type { ResendProviderUnavailableError } from "@/convex/lib/resendErrors";
import { sha256Hex } from "@/convex/lib/sha256";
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
 * It reads the Registration afresh, so a send that waited its turn or is being tried again uses the current name and address. A first confirmation is not sent, and is reported `missing`, when the Registration or Event is gone or the Ticket has since been restricted: the restriction sent its own email.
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
    : data && {
        purpose: "confirmation",
        ticketId: data.ticketId,
        recipientHash: yield* Effect.promise(() => sha256Hex(data.attendeeEmail)),
      };

  if (!isEmailConfigured()) {
    return yield* new EmailConfigError({
      operation: "sendConfirmationEmail",
      reason: "TransportNotConfigured",
      idempotencyKey: seed ? emailIdempotencyKey(seed) : undefined,
      message: "Confirmation email could not be sent because email delivery is not configured.",
    });
  }

  if (!data || !seed || (!resend && data.restriction)) return { status: "missing" };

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

function confirmationSendOutcome(
  outcome: ConfirmationSendResult,
): Infer<typeof sendConfirmationResultValidator> {
  switch (outcome.status) {
    case "sent":
      return { kind: "sent", handoff: outcome.handoff };
    case "missing":
      return { kind: "missing" };
    case "suppressed":
      return { kind: "suppressed", reason: outcome.reason };
    default:
      return casesHandled(outcome, "Unknown confirmation send status");
  }
}

/** Internal action wrapper that sends a Registration confirmation email via `sendConfirmationEmail`. */
export const sendConfirmation = internalAction({
  args: {
    accessToken: v.string(),
    resend: v.optional(confirmationResendReservationValidator),
    audit: v.optional(confirmationResendAudit),
  },
  returns: sendConfirmationResultValidator,
  handler: async (ctx, args) =>
    await runConvexAction(
      sendConfirmationEmail(ctx, args).pipe(
        Effect.map(confirmationSendOutcome),
        Effect.catch((cause) =>
          Effect.as(logConfirmationFailure(cause), confirmationFailureOutcome(cause)),
        ),
      ),
      casesHandled,
    ),
});

/** How long a first confirmation email is tried for. Resend drops a repeat of an email it already accepted for 24 hours after the first try, so this stays under that. */
const CONFIRMATION_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;

const FIRST_CONFIRMATION_RETRY_MS = 30 * 1000;

const LONGEST_CONFIRMATION_RETRY_MS = 15 * 60 * 1000;

/** Earlier tries of a first confirmation email: when the first one started, and how many there were. */
const confirmationRetry = v.object({ firstTriedAt: v.number(), tries: v.number() });

/**
 * Schedules another try of a first confirmation email that Resend was too busy or unreachable to take.
 *
 * The next try waits twice as long as the last, up to 15 minutes, or as long as Resend asked, plus a random part of half that, at most 7.5 minutes, so that emails refused together do not come back together.
 *
 * @returns Whether one was scheduled; `false` once it would start outside `CONFIRMATION_RETRY_WINDOW_MS`.
 */
const retryConfirmationLater = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  accessToken: string,
  { firstTriedAt, tries }: Infer<typeof confirmationRetry>,
  { reason, status, idempotencyKey, retryAfterMs }: ResendProviderUnavailableError,
): Effect.fn.Return<boolean> {
  const now = yield* Clock.currentTimeMillis;

  const waitMs = Math.max(
    retryAfterMs ?? 0,
    Math.min(FIRST_CONFIRMATION_RETRY_MS * 2 ** tries, LONGEST_CONFIRMATION_RETRY_MS),
  );

  const spreadMs = Math.min(waitMs, LONGEST_CONFIRMATION_RETRY_MS) / 2;
  const delayMs = Math.ceil(waitMs + spreadMs * (yield* Random.next));

  if (now + delayMs > firstTriedAt + CONFIRMATION_RETRY_WINDOW_MS) return false;

  yield* Effect.promise(() =>
    retryRefusedMutation(() =>
      ctx.scheduler.runAfter(delayMs, internal.communications.emails.sendScheduledConfirmation, {
        accessToken,
        retry: { firstTriedAt, tries: tries + 1 },
      }),
    ),
  );
  yield* Effect.logWarning(
    "Confirmation email will be tried again because Resend was unavailable",
    {
      reason,
      status,
      idempotencyKey,
      delayMs,
    } satisfies LogFields,
  );

  return true;
});

/**
 * Scheduled internal action that sends an initial Registration confirmation email, scheduling itself again while Resend is unavailable or over its limit.
 *
 * @throws {ConvexError} A safe error, failing the job, when Resend rejects the email or `CONFIRMATION_RETRY_WINDOW_MS` runs out.
 */
export const sendScheduledConfirmation = internalAction({
  args: { accessToken: v.string(), retry: v.optional(confirmationRetry) },
  returns: v.null(),
  handler: async (ctx, { accessToken, retry }) => {
    const earlier = retry ?? { firstTriedAt: Date.now(), tries: 0 };

    const outcome = await runConvexAction(
      sendConfirmationEmail(ctx, { accessToken }).pipe(
        Effect.map(confirmationSendOutcome),
        Effect.catchTag("ResendProviderUnavailableError", (cause) =>
          Effect.flatMap(retryConfirmationLater(ctx, accessToken, earlier, cause), (scheduled) =>
            scheduled ? Effect.succeed({ kind: "retrying" as const }) : Effect.fail(cause),
          ),
        ),
        Effect.catch((cause) =>
          Effect.as(logConfirmationFailure(cause), confirmationFailureOutcome(cause)),
        ),
      ),
      casesHandled,
    );

    switch (outcome.kind) {
      case "sent":
      case "retrying":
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
 * Send one Waitlist opening email, for jobs that were already scheduled when `sendWaitlistOpenBatch` was deployed: without this they would fail and leave their entries queued for good.
 *
 * Delete this, and the functions only it calls, once a release containing `sendWaitlistOpenBatch` has been deployed.
 *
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

type WaitlistOpenBatch = Infer<typeof notificationBatchSend>;

/** Renders and hands off some of a Waitlist opening batch, failing only the entries whose email does not render. */
const sendWaitlistOpenEmails = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  { eventId, reason, notificationQueuedAt }: WaitlistOpenBatch,
  entryIds: Id<"waitlistEntries">[],
  appUrl: string,
  renderEmail: typeof renderWaitlistOpenEmail,
): Effect.fn.Return<{ stopped: boolean }> {
  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.communications.emailData.waitlistOpenBatchData, {
      eventId,
      entryIds,
      notificationQueuedAt,
    }),
  );

  if (!data) return { stopped: true };

  const emails: FunctionArgs<typeof internal.waitlist.queueWaitlistOpenEmails>["emails"] = [];

  for (const { entryId, name, email } of data.recipients) {
    const html = yield* Effect.promise(() =>
      renderEmail({
        reason,
        recipientName: name,
        eventName: data.eventName,
        brand: data.brand,
        registrationUrl: `${appUrl}/events/${data.eventSlug}/register`,
      }),
    ).pipe(
      Effect.catchDefect((defect) =>
        Effect.logError("Waitlist open email could not be rendered", {
          entryId,
          ...errorLogFields(defect),
        } satisfies LogFields).pipe(
          Effect.andThen(
            markWaitlistEmailsFailed(ctx, [entryId], notificationQueuedAt, "email-not-queued"),
          ),
          Effect.as(null),
        ),
      ),
    );

    if (html === null) continue;

    emails.push({
      entryId,
      email,
      recipientName: name,
      replyTo: data.contactEmail,
      subject: waitlistOpenEmailSubject(reason, data.eventName),
      html,
    });
  }

  if (emails.length === 0) return { stopped: false };

  return yield* Effect.promise(() =>
    retryWriteConflicts(() =>
      ctx.runMutation(internal.waitlist.queueWaitlistOpenEmails, {
        eventId,
        notificationQueuedAt,
        emails,
      }),
    ),
  );
});

function markWaitlistEmailsFailed(
  ctx: ActionCtx,
  entryIds: Id<"waitlistEntries">[],
  notificationQueuedAt: number,
  reason: WaitlistNotificationFailure["reason"],
): Effect.Effect<void> {
  return Effect.promise(() =>
    ctx.runMutation(internal.waitlist.markNotificationsFailed, {
      entryIds,
      notificationQueuedAt,
      failure: { reason },
    }),
  ).pipe(Effect.asVoid);
}

/**
 * Emails a Waitlist opening batch in order, a few entries per transaction, and stops once the Event closes or fills.
 *
 * A batch that is tried again goes one entry at a time, so an entry that breaks its transaction cannot hold back the others.
 *
 * @throws Dies with the first Convex call's rejection after trying the rest of the batch.
 */
const sendWaitlistOpenBatchEmails = Effect.fn("sendWaitlistOpenBatchEmails")(
  function* (
    ctx: ActionCtx,
    batch: WaitlistOpenBatch,
    renderEmail: typeof renderWaitlistOpenEmail,
  ) {
    if (!isEmailConfigured()) {
      yield* Effect.logError(
        "Waitlist open emails were not sent because email delivery is not configured. Set RESEND_API_KEY on Convex.",
        { emailsNotSent: batch.entryIds.length } satisfies LogFields,
      );

      return yield* markWaitlistEmailsFailed(
        ctx,
        batch.entryIds,
        batch.notificationQueuedAt,
        "email-not-configured",
      );
    }

    const appUrl = yield* emailLinkBase();
    const chunkSize = batch.attempt === 1 ? HAND_OFF_MAX_EMAILS : 1;
    let firstDefect: Cause.Cause<never> | undefined;

    for (let start = 0; start < batch.entryIds.length; start += chunkSize) {
      const chunk = batch.entryIds.slice(start, start + chunkSize);

      const sent = yield* Effect.exit(
        sendWaitlistOpenEmails(ctx, batch, chunk, appUrl, renderEmail),
      );

      if (Exit.isFailure(sent)) firstDefect ??= sent.cause;
      else if (sent.value.stopped) break;
    }

    if (firstDefect) return yield* Effect.failCause(firstDefect);
  },
  (program, _ctx, { eventId, attempt }) => program.pipe(annotateLogFields({ eventId, attempt })),
);

/**
 * Email one batch of queued Waitlist Entries, then finish it so the sweep goes on to the next batch.
 *
 * @throws Dies with a Convex call's rejection, leaving the batch unfinished: `resumeNotificationBatch` tries its unsent entries again.
 */
export const emailWaitlistOpenBatch = Effect.fn("emailWaitlistOpenBatch")(function* (
  ctx: ActionCtx,
  batch: WaitlistOpenBatch,
  renderEmail: typeof renderWaitlistOpenEmail = renderWaitlistOpenEmail,
): Effect.fn.Return<void> {
  yield* sendWaitlistOpenBatchEmails(ctx, batch, renderEmail);
  yield* Effect.promise(() =>
    retryWriteConflicts(() => ctx.runMutation(internal.waitlist.finishNotificationBatch, batch)),
  );
});

/**
 * Scheduled internal action that runs `emailWaitlistOpenBatch` for one batch.
 *
 * @throws The defect, failing the job, when a Convex call rejects.
 */
export const sendWaitlistOpenBatch = internalAction({
  args: notificationBatchSend,
  handler: async (ctx, batch) => {
    await runConvexAction(emailWaitlistOpenBatch(ctx, batch), casesHandled);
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
