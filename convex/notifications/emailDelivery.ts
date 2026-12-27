import { vEmailId } from "@convex-dev/resend";
import type { EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import type { EmailHandle } from "@/convex/lib/resend";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";
import { applyEmailVerificationEvent } from "@/convex/notifications/emailVerification";
import { redactNotificationFailure } from "@/convex/notifications/notificationError";
import type { NotificationFailure } from "@/shared/notification-failure";
import { notificationEmailPurpose } from "@/convex/tables/notifications";
import { storedFingerprint } from "@/convex/notifications/targets";
import { casesHandled } from "@/shared/defects";

async function deliveryForReference(
  ctx: MutationCtx,
  reference: Pick<Doc<"notificationEmailDeliveries">, "resendEmailId" | "devOutboxId">,
): Promise<Doc<"notificationEmailDeliveries"> | null> {
  if (reference.resendEmailId) {
    return await ctx.db
      .query("notificationEmailDeliveries")
      .withIndex("by_resend_email_id", (q) => q.eq("resendEmailId", reference.resendEmailId))
      .unique();
  }

  if (reference.devOutboxId) {
    return await ctx.db
      .query("notificationEmailDeliveries")
      .withIndex("by_dev_outbox_id", (q) => q.eq("devOutboxId", reference.devOutboxId))
      .unique();
  }

  return null;
}

/** Insert a tracking record for an outgoing Notification email so later provider bounces or failures can update the Notification. */
export const recordSent = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    purpose: notificationEmailPurpose,
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
  },
  handler: async (ctx, args) => {
    const existing = await deliveryForReference(ctx, args);

    if (existing !== null) return;

    await ctx.db.insert("notificationEmailDeliveries", {
      notificationId: args.notificationId,
      fingerprint: args.fingerprint,
      purpose: args.purpose,
      resendEmailId: args.resendEmailId,
      devOutboxId: args.devOutboxId,
      createdAt: Date.now(),
    });
  },
});

async function recordEmailFailure(
  ctx: MutationCtx,
  delivery: Doc<"notificationEmailDeliveries">,
  unredacted: NotificationFailure,
): Promise<void> {
  const notification = await ctx.db.get("notifications", delivery.notificationId);

  if (!notification || storedFingerprint(notification) !== delivery.fingerprint) return;

  const failure = redactNotificationFailure(notification, unredacted);
  const now = Date.now();

  if (delivery.purpose === "verification") {
    await applyEmailVerificationEvent(ctx, notification, { type: "send-failed", failure }, now);

    return;
  }

  const health = transitionNotificationDelivery(deriveNotificationDeliveryState(notification), {
    type: "failed",
    at: now,
    failure,
  });

  await ctx.db.patch("notifications", notification._id, notificationDeliveryFields(health));
}

/** Apply a Resend delivery, bounce, failure, or complaint event to a tracked Notification email and delete the tracking row once settled. */
export async function applyNotificationEmailDeliveryEvent(
  ctx: MutationCtx,
  sent: EmailHandle,
  event: EmailEvent,
): Promise<void> {
  const delivery = await deliveryForReference(ctx, sent);

  if (delivery === null) return;

  switch (event.type) {
    case "email.delivered":
      break;
    case "email.bounced":
      await recordEmailFailure(ctx, delivery, {
        reason: "email-bounced",
        detail: event.data.bounce.message,
      });
      break;
    case "email.failed":
      await recordEmailFailure(ctx, delivery, {
        reason: "email-failed",
        detail: event.data.failed.reason,
      });
      break;
    case "email.complained":
      await recordEmailFailure(ctx, delivery, { reason: "email-complained" });
      break;
    case "email.sent":
    case "email.delivery_delayed":
    case "email.opened":
    case "email.clicked":
      return;
    default:
      return casesHandled(event);
  }

  await ctx.db.delete("notificationEmailDeliveries", delivery._id);
}
