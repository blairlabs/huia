import { Clock, Effect, Predicate, Result } from "effect";
import { v } from "convex/values";
import type { Infer } from "convex/values";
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
  NotificationHttp,
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailure,
} from "@/convex/notifications/notificationHttp";
import type {
  NotificationDeliveryError,
  NotificationEmailError,
  NotificationEmailSuppressedError,
  NotificationHttpError,
  NotificationHttpProvider,
  NotificationPayload,
} from "@/convex/notifications/notificationHttp";
import type { NotificationEmailOutcome } from "@/convex/notifications/emailSend";
import type { Id } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import type { LogFields } from "@/shared/log-line";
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
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { writeLog } from "@/convex/lib/log";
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
 * How a send to Discord or Pushover handles HTTP 429 and 5xx: a test send reports its first answer
 * to the organiser waiting on it, and a delivery retries while `stillWanted` answers `true`.
 */
export type NotificationSendRetry =
  | { readonly kind: "once" }
  | { readonly kind: "while"; readonly stillWanted: Effect.Effect<boolean> };

/**
 * Dispatch a Notification message or test payload over the target's Notification channel,
 * retrying as `retry` says.
 *
 * @returns Success when the channel accepted the message, or the `NotificationDeliveryError` describing why the last attempt failed.
 * @throws Dies when the `sendNotificationEmail` action hits a defect such as a rendering or database failure.
 */
export const sendNotification = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  target: NotificationTarget,
  content: NotificationContent,
  request: NotificationDeliveryRequest,
  retry: NotificationSendRetry,
): Effect.fn.Return<void, NotificationDeliveryError, NotificationHttp> {
  const http = yield* NotificationHttp;

  const post = (
    url: string,
    payload: NotificationPayload,
    provider: NotificationHttpProvider,
  ): Effect.Effect<void, NotificationHttpError> => {
    switch (retry.kind) {
      case "once":
        return http.post(url, payload, provider);
      case "while":
        return http.postWithRetry(url, payload, provider, retry.stillWanted);
      default:
        return casesHandled(retry);
    }
  };

  switch (target.connection.channel) {
    case "discord":
      return yield* post(
        target.connection.webhookUrl,
        content.kind === "test"
          ? buildDiscordTestNotification(target.brand)
          : buildDiscordNotification(target.brand, content.message),
        "Discord",
      );
    case "pushover":
      return yield* post(
        PUSHOVER_ENDPOINT,
        content.kind === "test"
          ? buildPushoverTestNotification(target.connection, target.brand)
          : buildPushoverNotification(target.connection, target.brand, content.message),
        "Pushover",
      );
    case "email": {
      const { connection } = target;

      const outcome = yield* Effect.promise(() =>
        ctx.runAction(internal.notifications.emailSend.sendNotificationEmail, {
          notificationId: target.notificationId,
          fingerprint: target.fingerprint,
          address: connection.address,
          brand: target.brand,
          content,
          seed: request.seed,
        }),
      );

      return yield* Effect.fromResult(notificationEmailResult(outcome, target.notificationId));
    }

    default:
      return casesHandled(target.connection);
  }
});

/**
 * Records a send's outcome in the Notification's delivery health, dated when its last attempt ended
 * so concurrent sends are ordered by attempt, and settles the claimed test send when `delivery`
 * names one.
 *
 * @returns The send with its outcome recorded: success, or the send's `NotificationDeliveryError` unchanged.
 * @throws Dies when `recordDelivery` fails.
 */
export function recordNotificationOutcome(
  ctx: ActionCtx,
  delivery: {
    readonly notificationId: Id<"notifications">;
    readonly fingerprint: string;
    readonly testSendId?: Id<"notificationTestSends">;
  },
) {
  const record = (
    outcome: Infer<typeof notificationDeliveryOutcomeValidator>,
    attemptedAt: number,
  ) =>
    Effect.promise(() =>
      ctx.runMutation(internal.notifications.delivery.recordDelivery, {
        ...delivery,
        outcome,
        attemptedAt,
      }),
    );

  return <R>(
    sent: Effect.Effect<void, NotificationDeliveryError, R>,
  ): Effect.Effect<void, NotificationDeliveryError, R> =>
    sent.pipe(
      Effect.tapError((error) =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          record(
            { kind: "failed", failure: notificationFailure(error) },
            Predicate.isTagged(error, "NotificationHttpStatusError") ? error.failedAt : now,
          ),
        ),
      ),
      Effect.andThen(
        Effect.flatMap(Clock.currentTimeMillis, (now) => record({ kind: "delivered" }, now)),
      ),
    );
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

    if (!connection) {
      writeLog(
        "error",
        "Dropped a notification because its saved connection is no longer valid. Save the connection again in Huia's notification settings.",
        { notificationId: notification._id, channel: notification.connection.channel },
      );
    }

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

/** Deliver a queued Notification event, retrying transient failures within the action while the Notification still wants the event at the same destination, and recording only the final outcome in delivery health; a failure is logged and ends the delivery. */
export const deliver = internalAction({
  args: {
    notificationId: v.id("notifications"),
    kind: notificationEventType,
    message: notificationMessageValidator,
    /** Unused: deliveries retry within the action. Kept for one release so retries already scheduled with an attempt number still validate. */
    attempt: v.optional(v.number()),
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

    await runConvexAction(
      sendNotification(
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
        {
          kind: "while",
          stillWanted: Effect.promise(() =>
            ctx.runQuery(internal.notifications.delivery.deliveryContext, {
              notificationId: args.notificationId,
            }),
          ).pipe(
            Effect.map(
              (current) =>
                current !== null &&
                current.enabledEvents.includes(args.kind) &&
                current.fingerprint === context.fingerprint,
            ),
          ),
        },
      ).pipe(
        recordNotificationOutcome(ctx, {
          notificationId: context.notificationId,
          fingerprint: context.fingerprint,
        }),
        Effect.catch((cause) =>
          Effect.logError(
            "Gave up delivering a notification. Check its destination in Huia's notification settings, then send a test message.",
            {
              notificationId: context.notificationId,
              notificationEvent: args.kind,
              errorTag: cause._tag,
              operation: cause.operation,
              reason: cause.reason,
              status: Predicate.isTagged(cause, "NotificationHttpStatusError")
                ? cause.status
                : undefined,
            } satisfies LogFields,
          ),
        ),
      ),
      casesHandled,
    );
  },
});

function withoutProviderDetail(failure: NotificationFailure): NotificationFailure {
  if (!("detail" in failure)) return failure;

  const { detail: _providerText, ...rest } = failure;

  return rest;
}

/** Persist a Notification delivery success or redacted failure when the stored connection fingerprint still matches the attempted target, and settle the claimed test send, without provider text, when one is given. An attempt older than the recorded one only moves the last success forward. */
export const recordDelivery = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    outcome: notificationDeliveryOutcomeValidator,
    testSendId: v.optional(v.id("notificationTestSends")),
    attemptedAt: v.optional(v.number()),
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

    const at = args.attemptedAt ?? Date.now();

    if (notification.lastAttemptAt !== undefined && notification.lastAttemptAt > at) {
      if (args.outcome.kind === "delivered" && at > (notification.lastSuccessAt ?? 0)) {
        await ctx.db.patch("notifications", args.notificationId, { lastSuccessAt: at });
      }

      return;
    }

    const health = transitionNotificationDelivery(
      deriveNotificationDeliveryState(notification),
      args.outcome.kind === "delivered"
        ? { type: "delivered", at }
        : {
            type: "failed",
            at,
            failure: redactNotificationFailure(notification, args.outcome.failure),
          },
    );

    await ctx.db.patch("notifications", args.notificationId, notificationDeliveryFields(health));
  },
});
