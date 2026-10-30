import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { isEmailConfigured, sendEmail } from "../lib/resend";
import type { NotificationBrand } from "@/shared/notification-content";
import { buildNotificationVerificationEmail } from "@/shared/notification-email";

const VERIFICATION_CODE_LENGTH = 6;
const VERIFICATION_CODE_MODULUS = 1_000_000;
const ERROR_MAX_CHARS = 300;

export const EMAIL_VERIFICATION_TTL_MS = 30 * 60 * 1_000;

export type EmailVerificationState = {
  emailVerificationCode: string;
  emailVerificationExpiresAt: number;
};

function newVerificationCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

  return String(value % VERIFICATION_CODE_MODULUS).padStart(VERIFICATION_CODE_LENGTH, "0");
}

export function newEmailVerificationState(now = Date.now()): EmailVerificationState {
  return {
    emailVerificationCode: newVerificationCode(),
    emailVerificationExpiresAt: now + EMAIL_VERIFICATION_TTL_MS,
  };
}

function redactAddress(address: string, value: string): string {
  return value.replaceAll(address, "[email address]").slice(0, ERROR_MAX_CHARS);
}

export async function sendNotificationVerificationEmail(
  ctx: MutationCtx,
  args: {
    notificationId: Id<"notifications">;
    address: string;
    code: string;
    expiresAt: number;
    brand: NotificationBrand;
  },
): Promise<void> {
  try {
    if (!isEmailConfigured()) throw new Error("Email delivery is not configured");

    const email = buildNotificationVerificationEmail({
      brand: args.brand,
      address: args.address,
      code: args.code,
      expiresInMinutes: Math.max(1, Math.round((args.expiresAt - Date.now()) / 60_000)),
    });

    await sendEmail(ctx, {
      to: args.address,
      replyTo: null,
      subject: email.subject,
      html: email.html,
      idempotencyKey: `notification-verification:${args.notificationId}:${args.code}`,
    });

    await ctx.db.patch("notifications", args.notificationId, {
      emailVerificationSentAt: Date.now(),
      emailVerificationError: undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification email could not be sent";

    await ctx.db.patch("notifications", args.notificationId, {
      emailVerificationError: redactAddress(args.address, message),
    });
  }
}
