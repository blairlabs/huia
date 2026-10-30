import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  CONFIRMATION_RESEND_COOLDOWN_MS,
  CONFIRMATION_RESEND_DAILY_LIMIT,
  CONFIRMATION_RESEND_WINDOW_MS,
} from "@/shared/limits";

type ConfirmationResendTarget = {
  eventId: Id<"events">;
  email: string;
  accessToken: string;
};

function cooldownMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  return `Please wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} before emailing this ticket again`;
}

async function reserveConfirmationResend(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  now: number,
): Promise<number> {
  const existing = await ctx.db
    .query("confirmationResends")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("email", email))
    .unique();

  if (!existing) {
    await ctx.db.insert("confirmationResends", {
      eventId,
      email,
      lastRequestedAt: now,
      windowStartedAt: now,
      windowCount: 1,
      totalCount: 1,
    });

    return 1;
  }

  const cooldownEndsAt = existing.lastRequestedAt + CONFIRMATION_RESEND_COOLDOWN_MS;

  if (now < cooldownEndsAt) throw new ConvexError(cooldownMessage(cooldownEndsAt - now));

  const windowExpired = now - existing.windowStartedAt >= CONFIRMATION_RESEND_WINDOW_MS;

  if (!windowExpired && existing.windowCount >= CONFIRMATION_RESEND_DAILY_LIMIT) {
    throw new ConvexError(
      "This ticket has been emailed too many times in the last 24 hours. Try again later.",
    );
  }

  const totalCount = existing.totalCount + 1;

  await ctx.db.patch("confirmationResends", existing._id, {
    lastRequestedAt: now,
    windowStartedAt: windowExpired ? now : existing.windowStartedAt,
    windowCount: windowExpired ? 1 : existing.windowCount + 1,
    totalCount,
  });

  return totalCount;
}

export function confirmationResendIdempotencyKey(accessToken: string, resendNumber: number) {
  return `confirmation:${accessToken}:resend:${resendNumber}`;
}

export async function scheduleConfirmationResend(
  ctx: MutationCtx,
  target: ConfirmationResendTarget,
): Promise<void> {
  const email = target.email.trim().toLowerCase();
  const resendNumber = await reserveConfirmationResend(ctx, target.eventId, email, Date.now());

  await ctx.scheduler.runAfter(0, internal.communications.emails.sendConfirmation, {
    accessToken: target.accessToken,
    idempotencyKey: confirmationResendIdempotencyKey(target.accessToken, resendNumber),
  });
}
