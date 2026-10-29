import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import type { NotificationBrand } from "@/shared/notification-content";
import { buildDiscordNotification } from "@/shared/notification-discord";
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
  notificationFingerprint,
  type NotificationConnection,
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

  return error.slice(0, ERROR_MAX_CHARS);
}

async function sendNotification(
  connection: NotificationConnection,
  brand: NotificationBrand,
  message: NotificationMessage,
): Promise<NotificationDeliveryOutcome> {
  switch (connection.channel) {
    case "discord":
      return await postNotificationJson(
        connection.webhookUrl,
        buildDiscordNotification(brand, message),
        "Discord",
      );
    case "pushover":
      return await postNotificationJson(
        PUSHOVER_ENDPOINT,
        buildPushoverNotification(connection, brand, message),
        "Pushover",
      );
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

    if (!org || !connection) return null;

    return {
      notificationId: notification._id,
      connection,
      enabledEvents: notification.enabledEvents,
      brand: await brandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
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

    const outcome = await sendNotification(context.connection, context.brand, args.message);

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
