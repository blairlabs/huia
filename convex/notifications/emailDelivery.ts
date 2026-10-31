import { vEmailId, type EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import type { SentEmail } from "../lib/resend";
import { redactNotificationError } from "./notificationError";
import { storedFingerprint } from "./targets";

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
    if (await deliveryForReference(ctx, args)) return;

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

export async function recordNotificationEmailEvent(
  ctx: MutationCtx,
  sent: SentEmail,
  event: EmailEvent,
): Promise<void> {
  const delivery = await deliveryForReference(ctx, sent);

  if (!delivery) return;

  if (event.type === "email.delivered") {
    await ctx.db.delete("notificationEmailDeliveries", delivery._id);

    return;
  }

  const failure = emailFailure(event);

  if (!failure) return;

  const notification = await ctx.db.get("notifications", delivery.notificationId);

  if (notification && storedFingerprint(notification) === delivery.fingerprint) {
    const error = redactNotificationError(notification, failure);

    if (delivery.purpose === "verification") {
      await ctx.db.patch("notifications", notification._id, { emailVerificationError: error });
    } else {
      await ctx.db.patch("notifications", notification._id, {
        lastAttemptAt: Date.now(),
        lastError: error,
      });
    }
  }

  await ctx.db.delete("notificationEmailDeliveries", delivery._id);
}
