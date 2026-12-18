import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalAction, internalMutation, internalQuery } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import {
  buildDiscordNotification,
  buildDiscordTestNotification,
} from "@/shared/notification-discord";
import { notificationEventType, type NotificationEventType } from "@/shared/notification-events";
import {
  isRetryableNotificationOutcome,
  notificationRetryDelayMs,
  NOTIFICATION_DELIVERY_ATTEMPTS,
  postNotificationJson,
  type NotificationDeliveryOutcome,
} from "@/convex/notifications/notificationHttp";
import {
  buildPushoverNotification,
  buildPushoverTestNotification,
  PUSHOVER_ENDPOINT,
} from "@/shared/notification-pushover";
import {
  notificationMessageValidator,
  type NotificationContent,
  type NotificationDeliveryRequest,
} from "@/convex/notifications/notificationMessage";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { storedFingerprint, type NotificationTarget } from "@/convex/notifications/targets";
import { redactNotificationError } from "@/convex/notifications/notificationError";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";

type NotificationDeliveryContext = NotificationTarget & {
  enabledEvents: NotificationEventType[];
};

/** Dispatch a Notification message or test payload over the target's Notification channel and return the delivery outcome. */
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
    case "email":
      return await ctx.runAction(internal.notifications.emailSend.sendNotificationEmail, {
        notificationId: target.notificationId,
        fingerprint: target.fingerprint,
        address: target.connection.address,
        brand: target.brand,
        content,
        ...request,
      });
  }
}

/** Load a Notification's validated connection, enabled events, and Branding for delivery, returning null if missing or not ready to deliver. */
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
      brand: await emailBrandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
      verified: true,
    };
  },
});

/** Deliver a queued Notification event, recording delivery health and scheduling retries for retryable failures up to the attempt cap. */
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
        seed: {
          purpose: "notification",
          notificationId: args.notificationId,
          deliveryId: args.deliveryId,
        },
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

/** Persist a Notification delivery success or redacted failure when the stored connection fingerprint still matches the attempted target. */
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

    const health = transitionNotificationDelivery(
      deriveNotificationDeliveryState(notification),
      args.success
        ? { type: "delivered", at: now }
        : {
            type: "failed",
            at: now,
            error: redactNotificationError(
              notification,
              args.error ?? "Notification delivery failed",
            ),
          },
    );

    await ctx.db.patch("notifications", args.notificationId, notificationDeliveryFields(health));
  },
});
