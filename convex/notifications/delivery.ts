import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { ActionCtx } from "../_generated/server";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import {
  buildDiscordNotification,
  buildDiscordTestNotification,
} from "@/shared/notification-discord";
import { buildNotificationEmail, buildNotificationTestEmail } from "@/shared/notification-email";
import { notificationEventType, type NotificationEventType } from "@/shared/notification-events";
import {
  isRetryableNotificationOutcome,
  notificationRetryDelayMs,
  NOTIFICATION_DELIVERY_ATTEMPTS,
  postNotificationJson,
  type NotificationDeliveryOutcome,
} from "./notificationHttp";
import {
  buildPushoverNotification,
  buildPushoverTestNotification,
  PUSHOVER_ENDPOINT,
} from "@/shared/notification-pushover";
import type { NotificationMessage } from "./notificationMessage";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "./notificationConnection";
import { brandFor, storedFingerprint, type NotificationTarget } from "./targets";
import { redactNotificationError } from "./notificationError";

type NotificationDeliveryContext = NotificationTarget & {
  enabledEvents: NotificationEventType[];
};

const notificationMessageValidator = v.object({
  title: v.string(),
  person: v.optional(v.string()),
  summary: v.string(),
  fields: v.array(
    v.object({
      label: v.string(),
      value: v.string(),
      inline: v.boolean(),
    }),
  ),
  url: v.optional(v.string()),
  timestamp: v.number(),
});

export type NotificationContent =
  | { kind: "message"; message: NotificationMessage }
  | { kind: "test" };

export type NotificationDeliveryRequest = {
  purpose: "notification" | "test";
  idempotencyKey: string;
  emailErrorLabel: string;
};

export async function sendNotification(
  ctx: ActionCtx,
  target: NotificationTarget,
  content: NotificationContent,
  request: NotificationDeliveryRequest,
): Promise<NotificationDeliveryOutcome> {
  switch (target.connection.channel) {
    case "discord":
      return await postNotificationJson(
        target.connection.webhookUrl,
        content.kind === "test"
          ? buildDiscordTestNotification(target.brand)
          : buildDiscordNotification(target.brand, content.message),
        "Discord",
      );
    case "pushover":
      return await postNotificationJson(
        PUSHOVER_ENDPOINT,
        content.kind === "test"
          ? buildPushoverTestNotification(target.connection, target.brand)
          : buildPushoverNotification(target.connection, target.brand, content.message),
        "Pushover",
      );
    case "email": {
      if (!isEmailConfigured()) {
        return {
          ok: false,
          status: 0,
          retryAfterMs: 0,
          error: "Email delivery is not configured",
        };
      }

      try {
        const email =
          content.kind === "test"
            ? buildNotificationTestEmail(target.brand)
            : buildNotificationEmail(target.brand, content.message);

        const sent = await sendEmail(ctx, {
          to: target.connection.address,
          replyTo: null,
          subject: email.subject,
          html: email.html,
          idempotencyKey: request.idempotencyKey,
        });

        await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
          notificationId: target.notificationId,
          fingerprint: target.fingerprint,
          purpose: request.purpose,
          ...("resendEmailId" in sent
            ? { resendEmailId: sent.resendEmailId }
            : { devOutboxId: sent.devOutboxId }),
        });

        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          retryAfterMs: 0,
          error: err instanceof Error ? err.message : request.emailErrorLabel,
        };
      }
    }
  }
}

export const deliveryContext = internalQuery({
  args: {
    notificationId: v.id("notifications"),
  },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification) return null;

    const org = await ctx.db.get("organizations", notification.orgId);
    const connection = connectionFromNotification(notification);

    if (!org || !connection || !isNotificationReadyToDeliver(notification)) return null;

    return {
      notificationId: notification._id,
      connection,
      enabledEvents: notification.enabledEvents,
      brand: await brandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
      verified: true,
    };
  },
});

export const deliver = internalAction({
  args: {
    notificationId: v.id("notifications"),
    kind: notificationEventType,
    message: notificationMessageValidator,
    attempt: v.number(),
    deliveryId: v.string(),
  },
  handler: async (ctx, args) => {
    const context: NotificationDeliveryContext | null = await ctx.runQuery(
      internal.notifications.delivery.deliveryContext,
      {
        notificationId: args.notificationId,
      },
    );

    if (!context || !context.enabledEvents.includes(args.kind)) return;

    const outcome = await sendNotification(
      ctx,
      context,
      { kind: "message", message: args.message },
      {
        purpose: "notification",
        idempotencyKey: `notification-email:${args.deliveryId}`,
        emailErrorLabel: "Email delivery failed",
      },
    );

    if (outcome.ok) {
      await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        notificationId: context.notificationId,
        fingerprint: context.fingerprint,
        success: true,
      });

      return;
    }

    if (
      isRetryableNotificationOutcome(outcome) &&
      args.attempt + 1 < NOTIFICATION_DELIVERY_ATTEMPTS
    ) {
      await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        notificationId: context.notificationId,
        fingerprint: context.fingerprint,
        success: false,
        error: outcome.error,
      });

      await ctx.scheduler.runAfter(
        notificationRetryDelayMs(outcome, args.attempt),
        internal.notifications.delivery.deliver,
        {
          ...args,
          attempt: args.attempt + 1,
        },
      );

      return;
    }

    await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
      notificationId: context.notificationId,
      fingerprint: context.fingerprint,
      success: false,
      error: outcome.error,
    });
  },
});

export const recordDelivery = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    success: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || storedFingerprint(notification) !== args.fingerprint) return;

    const now = Date.now();

    if (args.success) {
      await ctx.db.patch("notifications", args.notificationId, {
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastError: undefined,
      });

      return;
    }

    const error = redactNotificationError(
      notification,
      args.error ?? "Notification delivery failed",
    );

    await ctx.db.patch("notifications", args.notificationId, {
      lastAttemptAt: now,
      lastError: error,
    });
  },
});
