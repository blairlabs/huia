import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { action, internalQuery, mutation, query } from "../_generated/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireAdminOrganization } from "../lib/auth";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "./notificationConnection";
import {
  createNotificationArgs,
  updateNotificationArgs,
  validateNotificationConnection,
  verifyNotificationEmailArgs,
  type NotificationConnectionInput,
} from "@/shared/notification-settings";
import { validationError, zMutation } from "../lib/zodMutations";
import { MAX_NOTIFICATIONS_PER_ORG } from "./notificationLimits";
import { newVerificationCode, scheduleNotificationVerificationEmail } from "./emailVerification";
import { sendNotification } from "./delivery";
import { brandFor, storedFingerprint, type NotificationTarget } from "./targets";
import {
  EMAIL_VERIFICATION_REJECTION_MESSAGES,
  emailVerificationFields,
  emailVerificationState,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import {
  notificationDeliveryFields,
  notificationDeliveryHealth,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";

function connectionOrThrow(input: NotificationConnectionInput) {
  const validation = validateNotificationConnection(input);

  if (!validation.ok) throw validationError([validation.field], validation.error);

  return validation.connection;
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

export const create = zMutation({
  args: createNotificationArgs,
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await notificationsForOrg(ctx, org._id);

    if (existing.length >= MAX_NOTIFICATIONS_PER_ORG) {
      throw new ConvexError(`You can add up to ${MAX_NOTIFICATIONS_PER_ORG} Notifications`);
    }

    const connection = connectionOrThrow(args);
    const { enabledEvents } = args;
    const label = args.label || undefined;
    const now = Date.now();

    const verification =
      connection.channel === "email"
        ? emailVerificationFields(
            transitionEmailVerification(
              { kind: "awaiting-code" },
              { type: "code-issued", code: newVerificationCode(), now },
            ).state,
          )
        : null;

    const notificationId = await ctx.db.insert("notifications", {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      ...verification,
      updatedAt: now,
    });

    if (verification) await scheduleNotificationVerificationEmail(ctx, notificationId);

    return notificationId;
  },
});

export const update = zMutation({
  args: updateNotificationArgs,
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const existing = await ctx.db.get("notifications", args.notificationId);

    if (!existing || existing.orgId !== org._id) throw new ConvexError("Notification not found");

    const connection = connectionOrThrow(args);
    const { enabledEvents } = args;
    const label = args.label || undefined;
    const changed = storedFingerprint(existing) !== notificationFingerprint(connection);
    const now = Date.now();

    const keepsVerification =
      connection.channel === "email" &&
      existing.connection.channel === "email" &&
      existing.connection.address === connection.address;

    const health = notificationDeliveryHealth(existing);

    const delivery = changed
      ? transitionNotificationDelivery(health, { type: "connection-changed" })
      : health;

    const verification = emailVerificationState(existing, now);

    const verificationFields =
      connection.channel !== "email"
        ? emailVerificationFields({ kind: "awaiting-code" })
        : emailVerificationFields(
            keepsVerification
              ? verification
              : transitionEmailVerification(verification, {
                  type: "code-issued",
                  code: newVerificationCode(),
                  now,
                }).state,
          );

    await ctx.db.replace("notifications", existing._id, {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      updatedAt: now,
      ...notificationDeliveryFields(delivery),
      ...verificationFields,
    });

    if (connection.channel === "email" && !keepsVerification) {
      await scheduleNotificationVerificationEmail(ctx, existing._id);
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

  return notification;
}

export const verifyEmail = zMutation({
  args: verifyNotificationEmailArgs,
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);
    const notification = await emailNotificationForAdmin(ctx, org._id, args.notificationId);
    const now = Date.now();

    const transition = transitionEmailVerification(emailVerificationState(notification, now), {
      type: "code-entered",
      code: args.code,
      now,
    });

    await ctx.db.patch(
      "notifications",
      notification._id,
      emailVerificationFields(transition.state),
    );

    if (transition.outcome === "rejected") {
      return {
        ok: false as const,
        error: EMAIL_VERIFICATION_REJECTION_MESSAGES[transition.reason],
      };
    }

    return { ok: true as const };
  },
});

export const resendEmailVerification = mutation({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const org = await requireAdminOrganization(ctx);

    const notification = await emailNotificationForAdmin(ctx, org._id, args.notificationId);
    const now = Date.now();

    const transition = transitionEmailVerification(emailVerificationState(notification, now), {
      type: "code-resent",
      code: newVerificationCode(),
      now,
    });

    if (transition.state.kind !== "code-sent") return;

    await ctx.db.patch(
      "notifications",
      notification._id,
      emailVerificationFields(transition.state),
    );

    await scheduleNotificationVerificationEmail(ctx, notification._id);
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

    const outcome = await sendNotification(
      ctx,
      target,
      { kind: "test" },
      {
        purpose: "test",
        idempotencyKey: `notification-test:${crypto.randomUUID()}`,
        emailErrorLabel: "Test email failed",
      },
    );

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
