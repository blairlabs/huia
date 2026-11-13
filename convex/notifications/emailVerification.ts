import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import type { NotificationBrand } from "@/shared/notification-content";
import { buildNotificationVerificationEmail } from "@/shared/notification-email";
import { NOTIFICATION_VERIFICATION_CODE_LENGTH } from "@/shared/notification-settings";

const VERIFICATION_CODE_MODULUS = 10 ** NOTIFICATION_VERIFICATION_CODE_LENGTH;
const ERROR_MAX_CHARS = 300;

export const EMAIL_VERIFICATION_TTL_MS = 30 * 60 * 1_000;

export type EmailVerificationState = {
  emailVerificationCode: string;
  emailVerificationExpiresAt: number;
  emailVerificationAttempts: number;
};

export type VerificationEmailResult = { ok: true } | { ok: false; error: string };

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

export async function sendNotificationVerificationEmail(
  ctx: MutationCtx,
  args: {
    notificationId: Id<"notifications">;
    fingerprint: string;
    address: string;
    code: string;
    expiresAt: number;
    brand: NotificationBrand;
  },
): Promise<VerificationEmailResult> {
  try {
    if (!isEmailConfigured()) throw new Error("Email delivery is not configured");

    const email = buildNotificationVerificationEmail({
      brand: args.brand,
      address: args.address,
      code: args.code,
      expiresInMinutes: Math.max(1, Math.round((args.expiresAt - Date.now()) / 60_000)),
    });

    const sent = await sendEmail(ctx, {
      to: args.address,
      replyTo: null,
      subject: email.subject,
      html: email.html,
      idempotencyKey: `notification-verification:${args.notificationId}:${args.code}`,
    });

    await ctx.runMutation(internal.notifications.emailDelivery.recordSent, {
      notificationId: args.notificationId,
      fingerprint: args.fingerprint,
      purpose: "verification",
      ...("resendEmailId" in sent
        ? { resendEmailId: sent.resendEmailId }
        : { devOutboxId: sent.devOutboxId }),
    });

    await ctx.db.patch("notifications", args.notificationId, {
      emailVerificationSentAt: Date.now(),
      emailVerificationError: undefined,
    });

    return { ok: true };
  } catch (err) {
    const error = redactAddress(
      args.address,
      err instanceof Error ? err.message : "Verification email could not be sent",
    );

    await ctx.db.patch("notifications", args.notificationId, {
      emailVerificationError: error,
    });

    return { ok: false, error };
  }
}
