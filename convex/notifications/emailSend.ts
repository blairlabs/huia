"use node";

import { Match, Result } from "effect";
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
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import type { NotificationEmailSeed } from "@/convex/lib/emailSendSeed";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";
import { casesHandled } from "@/shared/defects";
import { notificationDeliverySeedValidator } from "@/convex/lib/emailSendSeed";
import { emailSuppressionReason } from "@/convex/tables/communications";
import {
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailureText,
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

async function sendRenderedNotificationEmail(
  ctx: ActionCtx,
  send: NotificationEmailSend,
): Promise<Result.Result<void, NotificationEmailError | NotificationEmailSuppressedError>> {
  if (!isEmailConfigured()) {
    return Result.fail(notificationEmailError(send.notificationId, "NotConfigured"));
  }

  const email = await send.render();

  const sent = await sendEmail(ctx, {
    to: send.address,
    replyTo: null,
    subject: email.subject,
    html: email.html,
    seed: send.seed,
  });

  if (Result.isFailure(sent)) {
    return Result.fail(
      Match.valueTags(sent.failure, {
        EmailConfigError: (cause) =>
          notificationEmailError(send.notificationId, "NotConfigured", cause),
        ResendProviderRejectedError: (cause) =>
          notificationEmailError(send.notificationId, "Rejected", cause),
      }),
    );
  }

  if ("suppressed" in sent.success) {
    return Result.fail(
      notificationEmailSuppressedError(send.notificationId, sent.success.suppressed),
    );
  }

  await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
    notificationId: send.notificationId,
    fingerprint: send.fingerprint,
    purpose: notificationEmailPurpose(send.seed),
    ...("resendEmailId" in sent.success
      ? { resendEmailId: sent.success.resendEmailId }
      : { devOutboxId: sent.success.devOutboxId }),
  });

  return Result.void;
}

const notificationEmailOutcomeValidator = v.union(
  v.object({ kind: v.literal("sent") }),
  v.object({ kind: v.literal("not-configured") }),
  v.object({ kind: v.literal("rejected") }),
  v.object({ kind: v.literal("suppressed"), reason: emailSuppressionReason }),
);

/** Outcome of `sendNotificationEmail`. */
export type NotificationEmailOutcome = Infer<typeof notificationEmailOutcomeValidator>;

const notificationEmailTarget = {
  notificationId: v.id("notifications"),
  fingerprint: v.string(),
  address: v.string(),
  brand: emailBrandValidator,
};

/**
 * Render and send a Notification event or test email.
 *
 * @returns `sent`, or `not-configured`, `rejected` or `suppressed` when email delivery is unavailable, the provider rejects the send, or the address is suppressed.
 * @throws {Error} When rendering or recording the sent email hits a defect.
 */
export const sendNotificationEmail = internalAction({
  args: {
    ...notificationEmailTarget,
    content: notificationContentValidator,
    seed: notificationDeliverySeedValidator,
  },
  returns: notificationEmailOutcomeValidator,
  handler: async (ctx, { content, ...args }): Promise<NotificationEmailOutcome> => {
    const sent = await sendRenderedNotificationEmail(ctx, {
      ...args,
      render: () =>
        content.kind === "test"
          ? renderNotificationTestEmail(args.brand)
          : renderNotificationEmail(args.brand, content.message),
    });

    return Result.match(sent, {
      onSuccess: () => ({ kind: "sent" as const }),
      onFailure: Match.valueTags({
        NotificationEmailError: ({ reason }) =>
          reason === "NotConfigured"
            ? { kind: "not-configured" as const }
            : { kind: "rejected" as const },
        NotificationEmailSuppressedError: ({ suppression }) => ({
          kind: "suppressed" as const,
          reason: suppression,
        }),
      }),
    });
  },
});

/** Send the current email Verification code for an email Notification if pending, and record the send result or failure. */
export const sendVerificationEmail = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, { notificationId }) => {
    const data = await ctx.runQuery(
      internal.notifications.emailVerification.verificationEmailData,
      {
        notificationId,
        now: Date.now(),
      },
    );

    if (!data) return;

    const outcome = await sendRenderedNotificationEmail(ctx, {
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
          expiresInMinutes: Math.max(1, Math.round((data.expiresAt - Date.now()) / 60_000)),
        }),
    });

    await ctx.runMutation(internal.notifications.emailVerification.recordVerificationEmail, {
      notificationId,
      code: data.code,
      error: Result.isFailure(outcome)
        ? notificationFailureText(outcome.failure, "Verification email could not be sent")
        : null,
    });
  },
});
