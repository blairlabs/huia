import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, internalQuery, mutation, query } from "../_generated/server";
import type { QueryCtx } from "../_generated/server";
import { requireAdminOrganization } from "../lib/auth";
import { notificationChannel } from "./notificationChannels";
import {
  connectionFromNotification,
  notificationFingerprint,
  validateNotificationConnection,
  type NotificationConnectionInput,
} from "./notificationConnection";
import { buildDiscordTestNotification } from "@/shared/notification-discord";
import {
  normalizeNotificationEvents,
  notificationEventType,
  type NotificationEventType,
} from "@/shared/notification-events";
import { postNotificationJson, type NotificationDeliveryOutcome } from "./notificationHttp";
import { MAX_NOTIFICATIONS_PER_ORG } from "./notificationLimits";
import { buildPushoverTestNotification, PUSHOVER_ENDPOINT } from "@/shared/notification-pushover";
import { brandFor, storedFingerprint, type NotificationTarget } from "./targets";

const LABEL_LIMIT = 80;

function normalizeLabel(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";

  return trimmed ? trimmed.slice(0, LABEL_LIMIT) : undefined;
}

function enabledEventsFor(values: readonly NotificationEventType[]): NotificationEventType[] {
  const enabledEvents = normalizeNotificationEvents(values);

  if (enabledEvents.length === 0) throw new ConvexError("Choose at least one notification event");

  return enabledEvents;
}

function connectionOrThrow(input: NotificationConnectionInput) {
  const validation = validateNotificationConnection(input);

  if (!validation.ok) throw new ConvexError(validation.error);

  return validation.connection;
}

async function sendTestNotification(
  target: NotificationTarget,
): Promise<NotificationDeliveryOutcome> {
  switch (target.connection.channel) {
    case "discord":
      return await postNotificationJson(
        target.connection.webhookUrl,
        buildDiscordTestNotification(target.brand),
        "Discord",
      );
    case "pushover":
      return await postNotificationJson(
        PUSHOVER_ENDPOINT,
        buildPushoverTestNotification(target.connection, target.brand),
        "Pushover",
      );
  }
}

async function notificationsForOrg(ctx: QueryCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("notifications")
    .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
    .take(MAX_NOTIFICATIONS_PER_ORG);
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);

    return await notificationsForOrg(ctx, org._id);
  },
});

export const create = mutation({
  args: {
    channel: notificationChannel,
    label: v.optional(v.string()),
    enabledEvents: v.array(notificationEventType),
    webhookUrl: v.optional(v.string()),
    appToken: v.optional(v.string()),
    userKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await notificationsForOrg(ctx, org._id);

    if (existing.length >= MAX_NOTIFICATIONS_PER_ORG) {
      throw new ConvexError(`You can add up to ${MAX_NOTIFICATIONS_PER_ORG} Notifications`);
    }

    const connection = connectionOrThrow(args);
    const enabledEvents = enabledEventsFor(args.enabledEvents);
    const label = normalizeLabel(args.label);
    const now = Date.now();

    return await ctx.db.insert("notifications", {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    notificationId: v.id("notifications"),
    channel: notificationChannel,
    label: v.optional(v.string()),
    enabledEvents: v.array(notificationEventType),
    webhookUrl: v.optional(v.string()),
    appToken: v.optional(v.string()),
    userKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await ctx.db.get("notifications", args.notificationId);

    if (!existing || existing.orgId !== org._id) throw new ConvexError("Notification not found");

    const connection = connectionOrThrow(args);
    const enabledEvents = enabledEventsFor(args.enabledEvents);
    const label = normalizeLabel(args.label);
    const changed = storedFingerprint(existing) !== notificationFingerprint(connection);
    const now = Date.now();

    const status = changed
      ? {}
      : {
          lastAttemptAt: existing.lastAttemptAt,
          lastSuccessAt: existing.lastSuccessAt,
          lastError: existing.lastError,
        };

    await ctx.db.replace("notifications", existing._id, {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      updatedAt: now,
      ...status,
    });
  },
});

export const remove = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await ctx.db.get("notifications", args.notificationId);

    if (!existing || existing.orgId !== org._id) throw new ConvexError("Notification not found");

    await ctx.db.delete("notifications", existing._id);
  },
});

export const testTarget = internalQuery({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || notification.orgId !== org._id) return null;

    const connection = connectionFromNotification(notification);

    if (!connection) {
      throw new ConvexError("The saved Notification connection is invalid. Save it again.");
    }

    return {
      notificationId: notification._id,
      connection,
      brand: await brandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- internal.notifications.manage.testTarget authorises the Admin before returning the connection.
export const sendTest = action({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const target: NotificationTarget | null = await ctx.runQuery(
      internal.notifications.manage.testTarget,
      { notificationId: args.notificationId },
    );

    if (!target) throw new ConvexError("Notification not found");

    const outcome = await sendTestNotification(target);

    if (!outcome.ok) {
      await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        notificationId: target.notificationId,
        fingerprint: target.fingerprint,
        success: false,
        error: outcome.error,
      });
      throw new ConvexError(outcome.error);
    }

    await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
      notificationId: target.notificationId,
      fingerprint: target.fingerprint,
      success: true,
    });
  },
});
