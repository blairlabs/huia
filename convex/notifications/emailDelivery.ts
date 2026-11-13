import { vEmailId, type EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import type { SentEmail } from "../lib/resend";
import {
  notificationDeliveryFields,
  notificationDeliveryHealth,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";
import {
  emailVerificationFields,
  emailVerificationState,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import { redactNotificationError } from "./notificationError";
import { storedFingerprint } from "./targets";

export type NotificationEmailDeliveryState =
  | { kind: "untracked" }
  | { kind: "tracking" }
  | { kind: "delivered" }
  | { kind: "failed"; error: string };

export type NotificationEmailDeliveryEvent =
  | { kind: "sent" }
  | { kind: "provider-event"; event: EmailEvent };

export function notificationEmailDeliveryState(
  delivery: Doc<"notificationEmailDeliveries"> | null,
): NotificationEmailDeliveryState {
  return delivery === null ? { kind: "untracked" } : { kind: "tracking" };
}

export function transitionNotificationEmailDelivery(
  state: NotificationEmailDeliveryState,
  event: NotificationEmailDeliveryEvent,
): NotificationEmailDeliveryState {
  if (state.kind === "delivered" || state.kind === "failed") return state;

  if (event.kind === "sent") return { kind: "tracking" };

  if (state.kind === "untracked") return state;

  if (event.event.type === "email.delivered") return { kind: "delivered" };

  const error = emailFailure(event.event);

  return error === null ? state : { kind: "failed", error };
}

function emailFailure(event: EmailEvent): string | null {
  switch (event.type) {
    case "email.bounced":
      return `Email bounced: ${event.data.bounce.message}`;
    case "email.failed":
      return event.data.failed.reason;
    case "email.complained":
      return "Recipient marked the email as spam";
    default:
      return null;
  }
}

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

export const recordSent = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    fingerprint: v.string(),
    purpose: v.union(v.literal("notification"), v.literal("test"), v.literal("verification")),
    resendEmailId: v.optional(vEmailId),
    devOutboxId: v.optional(v.id("devOutbox")),
  },
  handler: async (ctx, args) => {
    const existing = await deliveryForReference(ctx, args);

    const state = transitionNotificationEmailDelivery(notificationEmailDeliveryState(existing), {
      kind: "sent",
    });

    if (state.kind !== "tracking" || existing !== null) return;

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
  failure: string,
): Promise<void> {
  const notification = await ctx.db.get("notifications", delivery.notificationId);

  if (!notification || storedFingerprint(notification) !== delivery.fingerprint) return;

  const error = redactNotificationError(notification, failure);
  const now = Date.now();

  if (delivery.purpose === "verification") {
    const transition = transitionEmailVerification(emailVerificationState(notification, now), {
      type: "send-failed",
      error,
    });

    await ctx.db.patch(
      "notifications",
      notification._id,
      emailVerificationFields(transition.state),
    );

    return;
  }

  const health = transitionNotificationDelivery(notificationDeliveryHealth(notification), {
    type: "failed",
    at: now,
    error,
  });

  await ctx.db.patch("notifications", notification._id, notificationDeliveryFields(health));
}

export async function recordNotificationEmailEvent(
  ctx: MutationCtx,
  sent: SentEmail,
  event: EmailEvent,
): Promise<void> {
  const delivery = await deliveryForReference(ctx, sent);

  if (delivery === null) return;

  const state = transitionNotificationEmailDelivery(notificationEmailDeliveryState(delivery), {
    kind: "provider-event",
    event,
  });

  switch (state.kind) {
    case "untracked":
    case "tracking":
      return;
    case "delivered":
      await ctx.db.delete("notificationEmailDeliveries", delivery._id);

      return;
    case "failed":
      await recordEmailFailure(ctx, delivery, state.error);
      await ctx.db.delete("notificationEmailDeliveries", delivery._id);
  }
}
