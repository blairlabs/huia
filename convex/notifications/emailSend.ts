"use node";

import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalAction } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import {
  renderNotificationEmail,
  renderNotificationTestEmail,
  renderNotificationVerificationEmail,
} from "@/convex/communications/emails/notification";
import type { NotificationEmail } from "@/convex/communications/emails/notification";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import type { NotificationEmailSeed } from "@/convex/lib/emailSendSeed";
import { isEmailConfigured, queueEmail } from "@/convex/lib/resend";
import { casesHandled } from "@/shared/defects";
import type { LogFields } from "@/shared/log-line";
import { notificationDeliverySeedValidator } from "@/convex/lib/emailSendSeed";
import { emailSuppressionReason } from "@/convex/tables/communications";
import {
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailure,
} from "@/convex/notifications/notificationHttp";
import type {
  NotificationEmailError,
  NotificationEmailSuppressedError,
} from "@/convex/notifications/notificationHttp";
import { notificationContentValidator } from "@/convex/notifications/notificationMessage";

type NotificationEmailSend = {
  notificationId: Id<"notifications">;
  fingerprint: string;
  address: string;
  seed: NotificationEmailSeed;
  render: () => Promise<NotificationEmail>;
};

function notificationEmailPurpose(
  seed: NotificationEmailSeed,
): Doc<"notificationEmailDeliveries">["purpose"] {
  switch (seed.purpose) {
    case "notification":
      return "notification";
    case "notification-test":
      return "test";
    case "notification-verification":
      return "verification";
    default:
      return casesHandled(seed, "Unknown notification email seed purpose");
  }
}

const sendRenderedNotificationEmail = Effect.fn("sendRenderedNotificationEmail")(function* (
  ctx: ActionCtx,
  send: NotificationEmailSend,
): Effect.fn.Return<void, NotificationEmailError | NotificationEmailSuppressedError> {
  if (!isEmailConfigured()) {
    return yield* notificationEmailError(send.notificationId, "NotConfigured");
  }

  const email = yield* Effect.promise(() => send.render());

  const sent = yield* queueEmail(ctx, {
    to: send.address,
    replyTo: null,
    subject: email.subject,
    html: email.html,
    seed: send.seed,
  }).pipe(
    Effect.catchTags({
      EmailConfigError: (cause) =>
        Effect.fail(notificationEmailError(send.notificationId, "NotConfigured", cause)),
      ResendProviderRejectedError: (cause) =>
        Effect.fail(notificationEmailError(send.notificationId, "Rejected", cause)),
    }),
  );

  if ("suppressed" in sent) {
    return yield* notificationEmailSuppressedError(send.notificationId, sent.suppressed);
  }

  yield* Effect.promise(() =>
    ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
      notificationId: send.notificationId,
      fingerprint: send.fingerprint,
      purpose: notificationEmailPurpose(send.seed),
      ...("resendEmailId" in sent
        ? { resendEmailId: sent.resendEmailId }
        : { devOutboxId: sent.devOutboxId }),
    }),
  );
});

const notificationEmailOutcomeValidator = v.union(
  v.object({ kind: v.literal("sent") }),
  v.object({ kind: v.literal("not-configured") }),
  v.object({ kind: v.literal("rejected") }),
  v.object({ kind: v.literal("suppressed"), reason: emailSuppressionReason }),
);

/** Outcome of `sendNotificationEmail`. */
export type NotificationEmailOutcome = Infer<typeof notificationEmailOutcomeValidator>;

function notificationEmailFailureOutcome(
  error: NotificationEmailError | NotificationEmailSuppressedError,
): NotificationEmailOutcome {
  return Match.valueTags(error, {
    NotificationEmailError: ({ reason }): NotificationEmailOutcome =>
      reason === "NotConfigured" ? { kind: "not-configured" } : { kind: "rejected" },
    NotificationEmailSuppressedError: ({ suppression }): NotificationEmailOutcome => ({
      kind: "suppressed",
      reason: suppression,
    }),
  });
}

/**
 * Render and send a Notification event or test email. Its caller logs an outcome other than `sent`.
 *
 * @returns `sent`, or `not-configured`, `rejected` or `suppressed` when email delivery is unavailable, the provider rejects the send, or the address is suppressed.
 * @throws {Error} When rendering or recording the sent email hits a defect.
 */
export const sendNotificationEmail = internalAction({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    address: v.string(),
    brand: emailBrandValidator,
    content: notificationContentValidator,
    seed: notificationDeliverySeedValidator,
  },
  returns: notificationEmailOutcomeValidator,
  handler: async (ctx, { content, ...args }): Promise<NotificationEmailOutcome> =>
    await runConvexAction(
      sendRenderedNotificationEmail(ctx, {
        ...args,
        render: () =>
          content.kind === "test"
            ? renderNotificationTestEmail(args.brand)
            : renderNotificationEmail(args.brand, content.message),
      }).pipe(
        Effect.as<NotificationEmailOutcome>({ kind: "sent" }),
        Effect.catch((cause) => Effect.succeed(notificationEmailFailureOutcome(cause))),
      ),
      casesHandled,
    ),
});

const sendPendingVerificationEmail = Effect.fn("sendPendingVerificationEmail")(function* (
  ctx: ActionCtx,
  notificationId: Id<"notifications">,
) {
  const now = yield* Clock.currentTimeMillis;

  const data = yield* Effect.promise(() =>
    ctx.runQuery(internal.notifications.emailVerification.verificationEmailData, {
      notificationId,
      now,
    }),
  );

  if (!data) return;

  const renderedAt = yield* Clock.currentTimeMillis;

  const outcome = yield* sendRenderedNotificationEmail(ctx, {
    notificationId,
    fingerprint: data.fingerprint,
    address: data.address,
    seed: {
      purpose: "notification-verification",
      notificationId,
      code: data.code,
      expiresAt: data.expiresAt,
    },
    render: () =>
      renderNotificationVerificationEmail({
        brand: data.brand,
        address: data.address,
        code: data.code,
        expiresInMinutes: Math.max(1, Math.round((data.expiresAt - renderedAt) / 60_000)),
      }),
  }).pipe(
    Effect.tapErrorTag("NotificationEmailError", ({ operation, reason }) =>
      Effect.logError(
        "Notification verification email could not be sent. Check RESEND_API_KEY and EMAIL_FROM on Convex, then resend the code from Huia's notification settings.",
        { notificationId, operation, reason } satisfies LogFields,
      ),
    ),
    Effect.result,
  );

  yield* Effect.promise(() =>
    ctx.runMutation(internal.notifications.emailVerification.recordVerificationEmail, {
      notificationId,
      code: data.code,
      failure: Result.isFailure(outcome) ? notificationFailure(outcome.failure) : null,
    }),
  );
});

/** Send the current email Verification code for an email Notification if pending, and record the send result or failure. */
export const sendVerificationEmail = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, { notificationId }) => {
    await runConvexAction(sendPendingVerificationEmail(ctx, notificationId), casesHandled);
  },
});
