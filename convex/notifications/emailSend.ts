"use node";

import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalAction, type ActionCtx } from "../_generated/server";
import {
  renderNotificationEmail,
  renderNotificationTestEmail,
  renderNotificationVerificationEmail,
  type NotificationEmail,
} from "../communications/emails/notification";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import type { NotificationDeliveryOutcome } from "./notificationHttp";
import { notificationMessageValidator } from "./notificationMessage";
import { notificationBrandValidator } from "./targets";

type NotificationEmailSend = {
  notificationId: Id<"notifications">;
  fingerprint: string;
  address: string;
  purpose: "notification" | "test" | "verification";
  idempotencyKey: string;
  fallbackError: string;
  render: () => Promise<NotificationEmail>;
};

function failure(error: string): NotificationDeliveryOutcome {
  return { ok: false, status: 0, retryAfterMs: 0, error };
}

async function sendRenderedNotificationEmail(
  ctx: ActionCtx,
  send: NotificationEmailSend,
): Promise<NotificationDeliveryOutcome> {
  if (!isEmailConfigured()) return failure("Email delivery is not configured");

  try {
    const email = await send.render();

    const sent = await sendEmail(ctx, {
      to: send.address,
      replyTo: null,
      subject: email.subject,
      html: email.html,
      idempotencyKey: send.idempotencyKey,
    });

    await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
      notificationId: send.notificationId,
      fingerprint: send.fingerprint,
      purpose: send.purpose,
      ...("resendEmailId" in sent
        ? { resendEmailId: sent.resendEmailId }
        : { devOutboxId: sent.devOutboxId }),
    });

    return { ok: true };
  } catch (err) {
    return failure(err instanceof Error ? err.message : send.fallbackError);
  }
}

const notificationEmailTarget = {
  notificationId: v.id("notifications"),
  fingerprint: v.string(),
  address: v.string(),
  brand: notificationBrandValidator,
};

export const sendNotificationEmail = internalAction({
  args: {
    ...notificationEmailTarget,
    message: notificationMessageValidator,
    deliveryId: v.string(),
  },
  handler: async (ctx, args) =>
    await sendRenderedNotificationEmail(ctx, {
      ...args,
      purpose: "notification",
      idempotencyKey: `notification-email:${args.deliveryId}`,
      fallbackError: "Email delivery failed",
      render: () => renderNotificationEmail(args.brand, args.message),
    }),
});

export const sendTestEmail = internalAction({
  args: notificationEmailTarget,
  handler: async (ctx, args) =>
    await sendRenderedNotificationEmail(ctx, {
      ...args,
      purpose: "test",
      idempotencyKey: `notification-test:${crypto.randomUUID()}`,
      fallbackError: "Test email failed",
      render: () => renderNotificationTestEmail(args.brand),
    }),
});

export const sendVerificationEmail = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, { notificationId }) => {
    const data = await ctx.runQuery(
      internal.notifications.emailVerification.verificationEmailData,
      {
        notificationId,
      },
    );

    if (!data) return;

    const outcome = await sendRenderedNotificationEmail(ctx, {
      notificationId,
      fingerprint: data.fingerprint,
      address: data.address,
      purpose: "verification",
      idempotencyKey: `notification-verification:${notificationId}:${data.code}`,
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
