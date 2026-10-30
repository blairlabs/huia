import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { ActionCtx } from "../_generated/server";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import { buildDiscordNotification } from "@/shared/notification-discord";
import { buildNotificationEmail } from "@/shared/notification-email";
import { notificationEventType, type NotificationEventType } from "@/shared/notification-events";
import {
  isRetryableNotificationOutcome,
  notificationRetryDelayMs,
  NOTIFICATION_DELIVERY_ATTEMPTS,
  postNotificationJson,
  type NotificationDeliveryOutcome,
} from "./notificationHttp";
import { buildPushoverNotification, PUSHOVER_ENDPOINT } from "@/shared/notification-pushover";
import type { NotificationMessage } from "./notificationMessage";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "./notificationConnection";
import { brandFor, storedFingerprint, type NotificationTarget } from "./targets";

const ERROR_MAX_CHARS = 300;
const DISCORD_WEBHOOK_IN_TEXT = /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/\S+/giu;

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

function redactError(notification: Doc<"notifications">, value: string): string {
  let error = value.replaceAll(DISCORD_WEBHOOK_IN_TEXT, "[Discord webhook]");

  if (notification.connection.channel === "pushover") {
    error = error
      .replaceAll(notification.connection.appToken, "[Pushover application token]")
      .replaceAll(notification.connection.userKey, "[Pushover user key]");
  }

  if (notification.connection.channel === "email") {
    error = error.replaceAll(notification.connection.address, "[email address]");
  }

  return error.slice(0, ERROR_MAX_CHARS);
}

async function sendNotification(
  ctx: ActionCtx,
  target: NotificationTarget,
  message: NotificationMessage,
): Promise<NotificationDeliveryOutcome> {
  switch (target.connection.channel) {
    case "discord":
      return await postNotificationJson(
        target.connection.webhookUrl,
        buildDiscordNotification(target.brand, message),
        "Discord",
      );
    case "pushover":
      return await postNotificationJson(
        PUSHOVER_ENDPOINT,
        buildPushoverNotification(target.connection, target.brand, message),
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
        const email = buildNotificationEmail(target.brand, message);

        await sendEmail(ctx, {
          to: target.connection.address,
          replyTo: null,
          subject: email.subject,
          html: email.html,
          idempotencyKey:
            `notification-email:${target.notificationId}:${message.timestamp}:${message.title}`.slice(
              0,
              200,
            ),
        });

        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          status: 0,
          retryAfterMs: 0,
          error: err instanceof Error ? err.message : "Email delivery failed",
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
  },
  handler: async (ctx, args) => {
    const context: NotificationDeliveryContext | null = await ctx.runQuery(
      internal.notifications.delivery.deliveryContext,
      {
        notificationId: args.notificationId,
      },
    );

    if (!context || !context.enabledEvents.includes(args.kind)) return;

    const outcome = await sendNotification(ctx, context, args.message);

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

    const error = redactError(notification, args.error ?? "Notification delivery failed");

    await ctx.db.patch("notifications", args.notificationId, {
      lastAttemptAt: now,
      lastError: error,
    });
  },
});
