import { Result } from "effect";
import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalAction, internalMutation, internalQuery } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import {
  buildDiscordNotification,
  buildDiscordTestNotification,
} from "@/shared/notification-discord";
import { notificationEventType } from "@/shared/notification-events";
import type { NotificationEventType } from "@/shared/notification-events";
import {
  NOTIFICATION_DELIVERY_ATTEMPTS,
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailure,
  notificationRetryDelayMs,
  postNotificationJson,
} from "@/convex/notifications/notificationHttp";
import type {
  NotificationDeliveryError,
  NotificationEmailError,
  NotificationEmailSuppressedError,
} from "@/convex/notifications/notificationHttp";
import type { NotificationEmailOutcome } from "@/convex/notifications/emailSend";
import type { Id } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import {
  buildPushoverNotification,
  buildPushoverTestNotification,
  PUSHOVER_ENDPOINT,
} from "@/shared/notification-pushover";
import { notificationMessageValidator } from "@/convex/notifications/notificationMessage";
import type {
  NotificationContent,
  NotificationDeliveryRequest,
} from "@/convex/notifications/notificationMessage";
import {
  connectionFromNotification,
  isNotificationReadyToDeliver,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { storedFingerprint } from "@/convex/notifications/targets";
import type { NotificationTarget } from "@/convex/notifications/targets";
import { redactNotificationFailure } from "@/convex/notifications/notificationError";
import type { NotificationFailure } from "@/shared/notification-failure";
import { notificationDeliveryOutcomeValidator } from "@/convex/tables/notifications";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";

type NotificationDeliveryContext = NotificationTarget & {
  enabledEvents: NotificationEventType[];
};

function notificationEmailResult(
  outcome: NotificationEmailOutcome,
  notificationId: Id<"notifications">,
): Result.Result<void, NotificationEmailError | NotificationEmailSuppressedError> {
  switch (outcome.kind) {
    case "sent":
      return Result.void;
    case "not-configured":
      return Result.fail(notificationEmailError(notificationId, "NotConfigured"));
    case "rejected":
      return Result.fail(notificationEmailError(notificationId, "Rejected"));
    case "suppressed":
      return Result.fail(notificationEmailSuppressedError(notificationId, outcome.reason));
    default:
      return casesHandled(outcome, "Unknown notification email outcome");
  }
}

/**
 * Dispatch a Notification message or test payload over the target's Notification channel.
 *
 * @returns Success when the channel accepted the message, or the `NotificationDeliveryError` describing why the attempt failed.
 * @throws {Error} When the HTTP adapter or the `sendNotificationEmail` action hits a defect such as a rendering or database failure.
 */
export async function sendNotification(
  ctx: ActionCtx,
  target: NotificationTarget,
  content: NotificationContent,
  request: NotificationDeliveryRequest,
): Promise<Result.Result<void, NotificationDeliveryError>> {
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
      return notificationEmailResult(
        await ctx.runAction(internal.notifications.emailSend.sendNotificationEmail, {
          notificationId: target.notificationId,
          fingerprint: target.fingerprint,
          address: target.connection.address,
          brand: target.brand,
          content,
          seed: request.seed,
        }),
        target.notificationId,
      );
    default:
      return casesHandled(target.connection);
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

    const sent = await sendNotification(
      ctx,
      context,
      { kind: "message", message: args.message },
      {
        seed: {
          purpose: "notification",
          notificationId: args.notificationId,
          deliveryId: args.deliveryId,
        },
      },
    );

    if (Result.isSuccess(sent)) {
      await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        notificationId: context.notificationId,
        fingerprint: context.fingerprint,
        outcome: { kind: "delivered" },
      });

      return;
    }

    const failure = notificationFailure(sent.failure);
    const retryDelayMs = notificationRetryDelayMs(sent.failure, args.attempt);

    if (retryDelayMs !== null && args.attempt + 1 < NOTIFICATION_DELIVERY_ATTEMPTS) {
      await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        notificationId: context.notificationId,
        fingerprint: context.fingerprint,
        outcome: { kind: "failed", failure },
      });

      await ctx.scheduler.runAfter(retryDelayMs, internal.notifications.delivery.deliver, {
        ...args,
        attempt: args.attempt + 1,
      });

      return;
    }

    await ctx.runMutation(internal.notifications.delivery.recordDelivery, {
      notificationId: context.notificationId,
      fingerprint: context.fingerprint,
      outcome: { kind: "failed", failure },
    });
  },
});

function withoutProviderDetail(failure: NotificationFailure): NotificationFailure {
  if (!("detail" in failure)) return failure;

  const { detail: _providerText, ...rest } = failure;

  return rest;
}

/** Persist a Notification delivery success or redacted failure when the stored connection fingerprint still matches the attempted target, and settle the claimed test send, without provider text, when one is given. */
export const recordDelivery = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    outcome: notificationDeliveryOutcomeValidator,
    testSendId: v.optional(v.id("notificationTestSends")),
  },
  handler: async (ctx, args) => {
    if (args.testSendId !== undefined) {
      await ctx.db.patch("notificationTestSends", args.testSendId, {
        outcome:
          args.outcome.kind === "delivered"
            ? args.outcome
            : { kind: "failed", failure: withoutProviderDetail(args.outcome.failure) },
      });
    }

    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || storedFingerprint(notification) !== args.fingerprint) return;

    const now = Date.now();

    const health = transitionNotificationDelivery(
      deriveNotificationDeliveryState(notification),
      args.outcome.kind === "delivered"
        ? { type: "delivered", at: now }
        : {
            type: "failed",
            at: now,
            failure: redactNotificationFailure(notification, args.outcome.failure),
          },
    );

    await ctx.db.patch("notifications", args.notificationId, notificationDeliveryFields(health));
  },
});
