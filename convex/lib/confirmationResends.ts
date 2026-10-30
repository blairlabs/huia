import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import {
  CONFIRMATION_RESEND_COOLDOWN_MS,
  CONFIRMATION_RESEND_DAILY_LIMIT,
  CONFIRMATION_RESEND_WINDOW_MS,
} from "@/shared/limits";

export type ConfirmationResendTarget = {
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
  const event = await ctx.db.get("events", eventId);

  if (!event) throw new ConvexError("Event not found");

  const existing = await ctx.db
    .query("confirmationResends")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("email", email))
    .unique();

  if (!existing) {
    await ctx.db.insert("confirmationResends", {
      eventId,
      email,
      lastRequestedAt: now,
      recentRequestTimes: [now],
      totalCount: 1,
    });

    return 1;
  }

  const cooldownEndsAt = existing.lastRequestedAt + CONFIRMATION_RESEND_COOLDOWN_MS;

  if (now < cooldownEndsAt) throw new ConvexError(cooldownMessage(cooldownEndsAt - now));

  const recentRequestTimes = existing.recentRequestTimes.filter(
    (requestedAt) => now - requestedAt <= CONFIRMATION_RESEND_WINDOW_MS,
  );

  if (recentRequestTimes.length >= CONFIRMATION_RESEND_DAILY_LIMIT) {
    throw new ConvexError(
      "This ticket has been emailed too many times in the last 24 hours. Try again later.",
    );
  }

  const totalCount = existing.totalCount + 1;

  await ctx.db.patch("confirmationResends", existing._id, {
    lastRequestedAt: now,
    recentRequestTimes: [...recentRequestTimes, now],
    totalCount,
  });

  return totalCount;
}

export const reserve = internalMutation({
  args: { eventId: v.id("events"), email: v.string() },
  returns: v.number(),
  handler: async (ctx, { eventId, email }) =>
    await reserveConfirmationResend(ctx, eventId, email.trim().toLowerCase(), Date.now()),
});

export function confirmationResendIdempotencyKey(accessToken: string, resendNumber: number) {
  return `confirmation:${accessToken}:resend:${resendNumber}`;
}

export async function sendConfirmationResend(
  ctx: ActionCtx,
  target: ConfirmationResendTarget,
): Promise<ConfirmationSendResult> {
  const resendNumber: number = await ctx.runMutation(internal.lib.confirmationResends.reserve, {
    eventId: target.eventId,
    email: target.email,
  });

  return await ctx.runAction(internal.communications.emails.sendConfirmation, {
    accessToken: target.accessToken,
    idempotencyKey: confirmationResendIdempotencyKey(target.accessToken, resendNumber),
  });
}
