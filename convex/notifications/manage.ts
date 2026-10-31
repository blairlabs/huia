import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalQuery, mutation, query } from "../_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import { requireAdminOrganization } from "../lib/auth";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import { notificationChannel } from "./notificationChannels";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
  validateNotificationConnection,
  type NotificationConnectionInput,
} from "./notificationConnection";
import { buildDiscordTestNotification } from "@/shared/notification-discord";
import { buildNotificationTestEmail } from "@/shared/notification-email";
import {
  normalizeNotificationEvents,
  notificationEventType,
  type NotificationEventType,
} from "@/shared/notification-events";
import { postNotificationJson, type NotificationDeliveryOutcome } from "./notificationHttp";
import { MAX_NOTIFICATIONS_PER_ORG } from "./notificationLimits";
import { buildPushoverTestNotification, PUSHOVER_ENDPOINT } from "@/shared/notification-pushover";
import { newEmailVerificationState, sendNotificationVerificationEmail } from "./emailVerification";
import { brandFor, storedFingerprint, type NotificationTarget } from "./targets";

const LABEL_LIMIT = 80;
const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;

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
  ctx: ActionCtx,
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
        const email = buildNotificationTestEmail(target.brand);

        const sent = await sendEmail(ctx, {
          to: target.connection.address,
          replyTo: null,
          subject: email.subject,
          html: email.html,
          idempotencyKey: `notification-test:${crypto.randomUUID()}`,
        });

        await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
          notificationId: target.notificationId,
          fingerprint: target.fingerprint,
          purpose: "test",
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
          error: err instanceof Error ? err.message : "Test email failed",
        };
      }
    }
  }
}

async function notificationsForOrg(ctx: QueryCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("notifications")
    .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
    .take(MAX_NOTIFICATIONS_PER_ORG);
}

function clientNotification(notification: Doc<"notifications">) {
  const visible = { ...notification };

  delete visible.emailVerificationCode;
  delete visible.emailVerificationAttempts;

  return visible;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    const notifications = await notificationsForOrg(ctx, org._id);

    return notifications.map(clientNotification);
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
    address: v.optional(v.string()),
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
    const verification = connection.channel === "email" ? newEmailVerificationState(now) : null;

    const notificationId = await ctx.db.insert("notifications", {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      ...verification,
      updatedAt: now,
    });

    if (verification && connection.channel === "email") {
      await sendNotificationVerificationEmail(ctx, {
        notificationId,
        fingerprint: notificationFingerprint(connection),
        address: connection.address,
        code: verification.emailVerificationCode,
        expiresAt: verification.emailVerificationExpiresAt,
        brand: await brandFor(ctx, org),
      });
    }

    return notificationId;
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
    address: v.optional(v.string()),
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

    const keepsVerification =
      connection.channel === "email" &&
      existing.connection.channel === "email" &&
      existing.connection.address === connection.address;

    const verification =
      connection.channel === "email" && !keepsVerification ? newEmailVerificationState(now) : null;

    const status = changed
      ? {}
      : {
          lastAttemptAt: existing.lastAttemptAt,
          lastSuccessAt: existing.lastSuccessAt,
          lastError: existing.lastError,
        };

    const emailFields =
      connection.channel !== "email"
        ? {}
        : keepsVerification
          ? {
              emailVerifiedAt: existing.emailVerifiedAt,
              emailVerificationCode: existing.emailVerificationCode,
              emailVerificationSentAt: existing.emailVerificationSentAt,
              emailVerificationExpiresAt: existing.emailVerificationExpiresAt,
              emailVerificationAttempts: existing.emailVerificationAttempts,
              emailVerificationError: existing.emailVerificationError,
            }
          : (verification ?? {});

    await ctx.db.replace("notifications", existing._id, {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      updatedAt: now,
      ...status,
      ...emailFields,
    });

    if (verification && connection.channel === "email") {
      await sendNotificationVerificationEmail(ctx, {
        notificationId: existing._id,
        fingerprint: notificationFingerprint(connection),
        address: connection.address,
        code: verification.emailVerificationCode,
        expiresAt: verification.emailVerificationExpiresAt,
        brand: await brandFor(ctx, org),
      });
    }
  },
});

async function emailNotificationForAdmin(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  notificationId: Id<"notifications">,
) {
  const notification = await ctx.db.get("notifications", notificationId);

  if (!notification || notification.orgId !== orgId) {
    throw new ConvexError("Notification not found");
  }

  if (notification.connection.channel !== "email") {
    throw new ConvexError("This Notification does not use email");
  }

  return { notification, address: notification.connection.address };
}

export const verifyEmail = mutation({
  args: { notificationId: v.id("notifications"), code: v.string() },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const { notification } = await emailNotificationForAdmin(ctx, org._id, args.notificationId);

    if (notification.emailVerifiedAt !== undefined) return { ok: true as const };

    if (!notification.emailVerificationCode) {
      return { ok: false as const, error: "Request a new verification code" };
    }

    if (
      !notification.emailVerificationExpiresAt ||
      Date.now() > notification.emailVerificationExpiresAt
    ) {
      return {
        ok: false as const,
        error: "That verification code has expired. Send a new one.",
      };
    }

    if (args.code.trim() !== notification.emailVerificationCode) {
      const attempts = (notification.emailVerificationAttempts ?? 0) + 1;

      if (attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
        await ctx.db.patch("notifications", notification._id, {
          emailVerificationCode: undefined,
          emailVerificationExpiresAt: undefined,
          emailVerificationAttempts: 0,
        });

        return {
          ok: false as const,
          error: "Too many incorrect attempts. Send a new code.",
        };
      }

      await ctx.db.patch("notifications", notification._id, {
        emailVerificationAttempts: attempts,
      });

      return { ok: false as const, error: "That verification code is not correct" };
    }

    await ctx.db.patch("notifications", notification._id, {
      emailVerifiedAt: Date.now(),
      emailVerificationCode: undefined,
      emailVerificationExpiresAt: undefined,
      emailVerificationAttempts: undefined,
      emailVerificationError: undefined,
    });

    return { ok: true as const };
  },
});

export const resendEmailVerification = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);

    const { notification, address } = await emailNotificationForAdmin(
      ctx,
      org._id,
      args.notificationId,
    );

    if (notification.emailVerifiedAt !== undefined) return { ok: true as const };

    const verification = newEmailVerificationState();

    await ctx.db.patch("notifications", notification._id, {
      ...verification,
      emailVerificationError: undefined,
    });

    return await sendNotificationVerificationEmail(ctx, {
      notificationId: notification._id,
      fingerprint: notificationFingerprint(notification.connection),
      address,
      code: verification.emailVerificationCode,
      expiresAt: verification.emailVerificationExpiresAt,
      brand: await brandFor(ctx, org),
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
      verified: isNotificationReadyToDeliver(notification),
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

    if (!target.verified) {
      throw new ConvexError("Verify the email address before sending a test message");
    }

    const outcome = await sendTestNotification(ctx, target);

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
