import { v } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import {
  deriveEmailVerificationState,
  emailVerificationValue,
  outstandingVerificationCode,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import type {
  EmailVerificationEvent,
  EmailVerificationTransition,
} from "@/shared/notification-verification";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { notificationFingerprint } from "@/convex/notifications/notificationConnection";

const ERROR_MAX_CHARS = 300;

function redactAddress(address: string, value: string): string {
  return value.replaceAll(address, "[email address]").slice(0, ERROR_MAX_CHARS);
}

/** Transition an email Notification's verification state at `now` and patch the stored record unless the event is ignored. */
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

/** Enqueue immediate background delivery of the email Notification's current Verification code. */
export async function scheduleNotificationVerificationEmail(
  ctx: MutationCtx,
  notificationId: Id<"notifications">,
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.notifications.emailSend.sendVerificationEmail, {
    notificationId,
  });
}

/** Load the address, active Verification code, fingerprint, and Branding needed to send a verification email, or null if not awaiting code verification. */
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
      brand: await emailBrandFor(ctx, org),
    };
  },
});

/** Record whether a verification email send succeeded or failed when its code still matches the Notification's outstanding code, redacting the address from errors. */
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
