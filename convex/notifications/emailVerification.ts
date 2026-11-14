import { v } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "@/convex/_generated/server";
import {
  deriveEmailVerificationState,
  emailVerificationValue,
  outstandingVerificationCode,
  transitionEmailVerification,
  type EmailVerificationEvent,
  type EmailVerificationTransition,
} from "@/shared/notification-verification";
import { notificationFingerprint } from "@/convex/notifications/notificationConnection";
import { brandFor } from "@/convex/notifications/targets";
import { NOTIFICATION_VERIFICATION_CODE_LENGTH } from "@/shared/notification-settings";

const VERIFICATION_CODE_MODULUS = 10 ** NOTIFICATION_VERIFICATION_CODE_LENGTH;
const ERROR_MAX_CHARS = 300;

export function newVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

  return String(value % VERIFICATION_CODE_MODULUS).padStart(
    NOTIFICATION_VERIFICATION_CODE_LENGTH,
    "0",
  );
}

function redactAddress(address: string, value: string): string {
  return value.replaceAll(address, "[email address]").slice(0, ERROR_MAX_CHARS);
}

export async function applyEmailVerificationEvent(
  ctx: MutationCtx,
  notification: Doc<"notifications">,
  event: EmailVerificationEvent,
  now: number,
): Promise<EmailVerificationTransition> {
  const transition = transitionEmailVerification(
    deriveEmailVerificationState(notification, now),
    event,
  );

  if (transition.outcome !== "ignored") {
    await ctx.db.patch("notifications", notification._id, {
      verification: emailVerificationValue(transition.state),
    });
  }

  return transition;
}

export async function scheduleNotificationVerificationEmail(
  ctx: MutationCtx,
  notificationId: Id<"notifications">,
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.notifications.emailSend.sendVerificationEmail, {
    notificationId,
  });
}

export const verificationEmailData = internalQuery({
  args: { notificationId: v.id("notifications"), now: v.number() },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || notification.connection.channel !== "email") return null;

    const state = deriveEmailVerificationState(notification, args.now);

    if (state.kind !== "code-sent") return null;

    const org = await ctx.db.get("organizations", notification.orgId);

    if (!org) return null;

    return {
      address: notification.connection.address,
      code: state.code.code,
      expiresAt: state.code.expiresAt,
      fingerprint: notificationFingerprint(notification.connection),
      brand: await brandFor(ctx, org),
    };
  },
});

export const recordVerificationEmail = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    code: v.string(),
    error: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (!notification || notification.connection.channel !== "email") return;

    const now = Date.now();
    const state = deriveEmailVerificationState(notification, now);

    if (outstandingVerificationCode(state) !== args.code) return;

    await applyEmailVerificationEvent(
      ctx,
      notification,
      args.error === null
        ? { type: "email-sent", at: now }
        : {
            type: "send-failed",
            error: redactAddress(notification.connection.address, args.error),
          },
      now,
    );
  },
});
