import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { notificationFingerprint } from "./notificationConnection";
import { brandFor } from "./targets";
import { NOTIFICATION_VERIFICATION_CODE_LENGTH } from "@/shared/notification-settings";

const VERIFICATION_CODE_MODULUS = 10 ** NOTIFICATION_VERIFICATION_CODE_LENGTH;
const ERROR_MAX_CHARS = 300;

export const EMAIL_VERIFICATION_TTL_MS = 30 * 60 * 1_000;

export type EmailVerificationState = {
  emailVerificationCode: string;
  emailVerificationExpiresAt: number;
  emailVerificationAttempts: number;
};

function newVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

  return String(value % VERIFICATION_CODE_MODULUS).padStart(
    NOTIFICATION_VERIFICATION_CODE_LENGTH,
    "0",
  );
}

export function newEmailVerificationState(now = Date.now()): EmailVerificationState {
  return {
    emailVerificationCode: newVerificationCode(),
    emailVerificationExpiresAt: now + EMAIL_VERIFICATION_TTL_MS,
    emailVerificationAttempts: 0,
  };
}

function redactAddress(address: string, value: string): string {
  return value.replaceAll(address, "[email address]").slice(0, ERROR_MAX_CHARS);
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
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, args) => {
    const notification = await ctx.db.get("notifications", args.notificationId);

    if (
      !notification ||
      notification.connection.channel !== "email" ||
      notification.emailVerifiedAt !== undefined ||
      !notification.emailVerificationCode ||
      !notification.emailVerificationExpiresAt
    ) {
      return null;
    }

    const org = await ctx.db.get("organizations", notification.orgId);

    if (!org) return null;

    return {
      address: notification.connection.address,
      code: notification.emailVerificationCode,
      expiresAt: notification.emailVerificationExpiresAt,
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

    if (
      !notification ||
      notification.connection.channel !== "email" ||
      notification.emailVerificationCode !== args.code
    ) {
      return;
    }

    if (args.error === null) {
      await ctx.db.patch("notifications", notification._id, {
        emailVerificationSentAt: Date.now(),
        emailVerificationError: undefined,
      });

      return;
    }

    await ctx.db.patch("notifications", notification._id, {
      emailVerificationError: redactAddress(notification.connection.address, args.error),
    });
  },
});
