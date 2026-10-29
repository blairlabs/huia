import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { findAppUrl } from "./lib/appUrl";
import { requireAdminOrganization } from "./lib/auth";
import { notificationChannel } from "./lib/notificationChannels";
import {
  connectionFromNotification,
  notificationFingerprint,
  validateNotificationConnection,
  type NotificationConnection,
  type NotificationConnectionInput,
} from "./lib/notificationConnection";
import type { NotificationBrand, NotificationEventFacts } from "./lib/notificationContent";
import { buildDiscordNotification, buildDiscordTestNotification } from "./lib/notificationDiscord";
import {
  normalizeNotificationEvents,
  notificationEventType,
  type NotificationEventType,
} from "./lib/notificationEvents";
import {
  isRetryableNotificationOutcome,
  notificationRetryDelayMs,
  NOTIFICATION_DELIVERY_ATTEMPTS,
  postNotificationJson,
  type NotificationDeliveryOutcome,
} from "./lib/notificationHttp";
import { MAX_NOTIFICATIONS_PER_ORG } from "./lib/notificationLimits";
import {
  buildPushoverNotification,
  buildPushoverTestNotification,
  PUSHOVER_ENDPOINT,
} from "./lib/notificationPushover";

const LABEL_LIMIT = 80;
const ERROR_MAX_CHARS = 300;
const DISCORD_WEBHOOK_IN_TEXT = /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/\S+/giu;

type NotificationTarget = {
  notificationId: Id<"notifications">;
  connection: NotificationConnection;
  brand: NotificationBrand;
  fingerprint: string;
};

type NotificationDeliveryContext = NotificationTarget & {
  enabledEvents: NotificationEventType[];
  event: {
    name: string;
    startDate?: number;
    endDate?: number;
    location?: string;
    registeredCount: number;
    waitlistCount: number;
  };
  eventId: Id<"events">;
  appUrl: string | null;
};

async function brandFor(ctx: QueryCtx, org: Doc<"organizations">) {
  const [iconUrl, logoUrl] = await Promise.all([
    org.iconStorageId ? ctx.storage.getUrl(org.iconStorageId) : Promise.resolve(null),
    org.logoStorageId ? ctx.storage.getUrl(org.logoStorageId) : Promise.resolve(null),
  ]);

  return {
    name: org.name,
    accentColor: org.accentColor,
    iconUrl,
    logoUrl,
  };
}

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

function storedFingerprint(notification: Doc<"notifications">): string | null {
  const connection = connectionFromNotification(notification);

  return connection ? notificationFingerprint(connection) : null;
}

function redactError(notification: Doc<"notifications">, value: string): string {
  let error = value.replaceAll(DISCORD_WEBHOOK_IN_TEXT, "[Discord webhook]");

  if (notification.connection.channel === "pushover") {
    error = error
      .replaceAll(notification.connection.appToken, "[Pushover application token]")
      .replaceAll(notification.connection.userKey, "[Pushover user key]");
  }

  return error.slice(0, ERROR_MAX_CHARS);
}

function dashboardUrl(context: NotificationDeliveryContext, kind: NotificationEventType) {
  if (!context.appUrl) return undefined;

  const path = kind === "registration.created" ? "participants" : "waitlist";

  return `${context.appUrl}/dashboard/events/${context.eventId}/${path}`;
}

function eventFacts(
  context: NotificationDeliveryContext,
  kind: NotificationEventType,
  participantName: string,
): NotificationEventFacts {
  return {
    kind,
    participantName,
    name: context.event.name,
    startDate: context.event.startDate,
    endDate: context.event.endDate,
    location: context.event.location,
    registeredCount: context.event.registeredCount,
    waitlistCount: context.event.waitlistCount,
    url: dashboardUrl(context, kind),
    timestamp: Date.now(),
  };
}

async function sendNotification(
  connection: NotificationConnection,
  brand: NotificationBrand,
  facts: NotificationEventFacts,
): Promise<NotificationDeliveryOutcome> {
  switch (connection.channel) {
    case "discord":
      return await postNotificationJson(
        connection.webhookUrl,
        buildDiscordNotification(brand, facts),
        "Discord",
      );
    case "pushover":
      return await postNotificationJson(
        PUSHOVER_ENDPOINT,
        buildPushoverNotification(connection, brand, facts),
        "Pushover",
      );
  }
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

// eslint-disable-next-line @convex-dev/require-access-control -- internal.notifications.testTarget authorises the Admin before returning the connection.
export const sendTest = action({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const target: NotificationTarget | null = await ctx.runQuery(
      internal.notifications.testTarget,
      { notificationId: args.notificationId },
    );

    if (!target) throw new ConvexError("Notification not found");

    const outcome = await sendTestNotification(target);

    if (!outcome.ok) {
      await ctx.runMutation(internal.notifications.recordDelivery, {
        notificationId: target.notificationId,
        fingerprint: target.fingerprint,
        success: false,
        error: outcome.error,
      });
      throw new ConvexError(outcome.error);
    }

    await ctx.runMutation(internal.notifications.recordDelivery, {
      notificationId: target.notificationId,
      fingerprint: target.fingerprint,
      success: true,
    });
  },
});

export const deliveryContext = internalQuery({
  args: {
    notificationId: v.id("notifications"),
    eventId: v.id("events"),
  },
  handler: async (ctx, args) => {
    const [notification, event] = await Promise.all([
      ctx.db.get("notifications", args.notificationId),
      ctx.db.get("events", args.eventId),
    ]);

    if (!notification || !event || event.orgId !== notification.orgId) return null;

    const org = await ctx.db.get("organizations", notification.orgId);
    const connection = connectionFromNotification(notification);

    if (!org || !connection) return null;

    return {
      notificationId: notification._id,
      connection,
      enabledEvents: notification.enabledEvents,
      brand: await brandFor(ctx, org),
      fingerprint: notificationFingerprint(connection),
      event: {
        name: event.name,
        startDate: event.startDate,
        endDate: event.endDate,
        location: event.location,
        registeredCount: event.registeredCount,
        waitlistCount: event.waitlistCount,
      },
      eventId: event._id,
      appUrl: findAppUrl() ?? null,
    };
  },
});

export const deliver = internalAction({
  args: {
    notificationId: v.id("notifications"),
    eventId: v.id("events"),
    kind: notificationEventType,
    participantName: v.string(),
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const context: NotificationDeliveryContext | null = await ctx.runQuery(
      internal.notifications.deliveryContext,
      {
        notificationId: args.notificationId,
        eventId: args.eventId,
      },
    );

    if (!context || !context.enabledEvents.includes(args.kind)) return;

    const outcome = await sendNotification(
      context.connection,
      context.brand,
      eventFacts(context, args.kind, args.participantName),
    );

    if (outcome.ok) {
      await ctx.runMutation(internal.notifications.recordDelivery, {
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
      await ctx.runMutation(internal.notifications.recordDelivery, {
        notificationId: context.notificationId,
        fingerprint: context.fingerprint,
        success: false,
        error: outcome.error,
      });

      await ctx.scheduler.runAfter(
        notificationRetryDelayMs(outcome, args.attempt),
        internal.notifications.deliver,
        {
          ...args,
          attempt: args.attempt + 1,
        },
      );

      return;
    }

    await ctx.runMutation(internal.notifications.recordDelivery, {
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
