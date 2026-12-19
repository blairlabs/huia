"use node";

import { Match, Result } from "effect";
import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalAction, type ActionCtx } from "@/convex/_generated/server";
import {
  renderNotificationEmail,
  renderNotificationTestEmail,
  renderNotificationVerificationEmail,
  type NotificationEmail,
} from "@/convex/communications/emails/notification";
import { emailBrandValidator } from "@/convex/lib/emailBrand";
import type { NotificationEmailSeed } from "@/convex/lib/emailSendSeed";
import { isEmailConfigured, sendEmail } from "@/convex/lib/resend";
import { casesHandled } from "@/shared/defects";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import type { NotificationDeliveryOutcome } from "@/convex/notifications/notificationHttp";
import {
  notificationContentValidator,
  notificationDeliveryRequestValidator,
} from "@/convex/notifications/notificationMessage";

type NotificationEmailSend = {
  notificationId: Id<"notifications">;
  fingerprint: string;
  address: string;
  seed: NotificationEmailSeed;
  fallbackError: string;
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

function failure(error: string): NotificationDeliveryOutcome {
  return { ok: false, status: 0, retryAfterMs: 0, error };
}

async function sendRenderedNotificationEmail(
  ctx: ActionCtx,
  send: NotificationEmailSend,
): Promise<NotificationDeliveryOutcome> {
  if (!isEmailConfigured()) return failure("Email delivery is not configured");

  const email = await send.render();

  const sent = await sendEmail(ctx, {
    to: send.address,
    replyTo: null,
    subject: email.subject,
    html: email.html,
    seed: send.seed,
  });

  if (Result.isFailure(sent)) {
    return failure(
      Match.valueTags(sent.failure, {
        EmailConfigError: () => "Email delivery is not configured",
        ResendProviderRejectedError: () => send.fallbackError,
      }),
    );
  }

  if ("suppressed" in sent.success)
    return failure(emailSuppressionMessage(sent.success.suppressed));

  await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
    notificationId: send.notificationId,
    fingerprint: send.fingerprint,
    purpose: notificationEmailPurpose(send.seed),
    ...("resendEmailId" in sent.success
      ? { resendEmailId: sent.success.resendEmailId }
      : { devOutboxId: sent.success.devOutboxId }),
  });

  return { ok: true };
}

const notificationEmailTarget = {
  notificationId: v.id("notifications"),
  fingerprint: v.string(),
  address: v.string(),
  brand: emailBrandValidator,
};

/** Render and send a Notification event or test email, returning a delivery outcome without throwing on send or suppression errors. */
export const sendNotificationEmail = internalAction({
  args: {
    ...notificationEmailTarget,
    content: notificationContentValidator,
    ...notificationDeliveryRequestValidator,
  },
  handler: async (ctx, { content, emailErrorLabel, ...args }) =>
    await sendRenderedNotificationEmail(ctx, {
      ...args,
      fallbackError: emailErrorLabel,
      render: () =>
        content.kind === "test"
          ? renderNotificationTestEmail(args.brand)
          : renderNotificationEmail(args.brand, content.message),
    }),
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
      fallbackError: "Verification email could not be sent",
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
      error: outcome.ok ? null : outcome.error,
    });
  },
});
