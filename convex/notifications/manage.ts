import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { action, internalQuery, mutation, query } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { requireAdminOrganization } from "@/convex/lib/auth";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";
import {
  createNotificationArgs,
  updateNotificationArgs,
  validateNotificationConnection,
  verifyNotificationEmailArgs,
  type NotificationConnectionInput,
} from "@/shared/notification-settings";
import { validationError, zMutation } from "@/convex/lib/zodMutations";
import { MAX_NOTIFICATIONS_PER_ORG } from "@/convex/notifications/notificationLimits";
import {
  applyEmailVerificationEvent,
  scheduleNotificationVerificationEmail,
} from "@/convex/notifications/emailVerification";
import { newVerificationCode } from "@/shared/verification-code";
import { sendNotification } from "@/convex/notifications/delivery";
import {
  brandFor,
  storedFingerprint,
  type NotificationTarget,
} from "@/convex/notifications/targets";
import {
  EMAIL_VERIFICATION_REJECTION_MESSAGES,
  emailVerificationValue,
  redactedEmailVerification,
  deriveEmailVerificationState,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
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
  return {
    ...notification,
    verification: redactedEmailVerification(notification.verification),
  };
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
        ? emailVerificationValue(
            transitionEmailVerification(
              { kind: "awaiting-code" },
              { type: "address-changed", code: newVerificationCode(), now },
            ).state,
          )
        : { kind: "none" as const };

    const notificationId = await ctx.db.insert("notifications", {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      verification,
      updatedAt: now,
    });

    if (connection.channel === "email") {
      await scheduleNotificationVerificationEmail(ctx, notificationId);
    }

    return notificationId;
  },
});

function emailVerificationAfterUpdate(
  existing: Doc<"notifications">,
  keepsVerification: boolean,
  now: number,
) {
  if (keepsVerification) return existing.verification;

  return emailVerificationValue(
    transitionEmailVerification(deriveEmailVerificationState(existing, now), {
      type: "address-changed",
      code: newVerificationCode(),
      now,
    }).state,
  );
}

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

    const health = deriveNotificationDeliveryState(existing);

    const delivery = changed
      ? transitionNotificationDelivery(health, { type: "connection-changed" })
      : health;

    const verification =
      connection.channel === "email"
        ? emailVerificationAfterUpdate(existing, keepsVerification, now)
        : { kind: "none" as const };

    await ctx.db.replace("notifications", existing._id, {
      orgId: org._id,
      label,
      enabledEvents,
      connection,
      verification,
      updatedAt: now,
      ...notificationDeliveryFields(delivery),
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

    const transition = await applyEmailVerificationEvent(
      ctx,
      notification,
      { type: "code-entered", code: args.code, now },
      now,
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

    const transition = await applyEmailVerificationEvent(
      ctx,
      notification,
      { type: "code-resent", code: newVerificationCode(), now },
      now,
    );

    if (transition.outcome !== "applied") return;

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
        seed: {
          purpose: "notification-test",
          notificationId: target.notificationId,
          testId: crypto.randomUUID(),
        },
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
