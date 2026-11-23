import { appendAuditEntry, auditActorValidator } from "@/convex/lib/auditLog";
import { sendEmail } from "@/convex/lib/resend";
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx } from "@/convex/_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import {
  CONFIRMATION_RESEND_COOLDOWN_MS,
  CONFIRMATION_RESEND_DAILY_LIMIT,
  CONFIRMATION_RESEND_WINDOW_MS,
} from "@/shared/limits";
import {
  confirmationResendReservationValidator,
  type ConfirmationResendReservation,
} from "@/convex/lib/emailSendSeed";

export type ConfirmationResendTarget = {
  eventId: Id<"events">;
  email: string;
  accessToken: string;
};

function cooldownMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  return `Please wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} before emailing this ticket again`;
}

export async function reserveConfirmationResend(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  now: number,
): Promise<ConfirmationResendReservation> {
  const event = await ctx.db.get("events", eventId);

  if (!event) throw new ConvexError("Event not found");

  const existing = await ctx.db
    .query("confirmationResends")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("email", email))
    .unique();

  if (!existing) {
    const resendId = await ctx.db.insert("confirmationResends", {
      eventId,
      email,
      lastRequestedAt: now,
      recentRequestTimes: [now],
      totalCount: 1,
    });

    return { resendId, resendNumber: 1 };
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

  return { resendId: existing._id, resendNumber: totalCount };
}

export const reserve = internalMutation({
  args: { eventId: v.id("events"), email: v.string() },
  returns: confirmationResendReservationValidator,
  handler: async (ctx, { eventId, email }) =>
    await reserveConfirmationResend(ctx, eventId, email.trim().toLowerCase(), Date.now()),
});

export const confirmationResendAudit = v.object({
  actor: auditActorValidator,
  eventId: v.id("events"),
  registrationId: v.id("registrations"),
  attendeeName: v.string(),
});

export const queueMemberResend = internalMutation({
  args: {
    audit: confirmationResendAudit,
    resend: confirmationResendReservationValidator,
    to: v.string(),
    replyTo: v.union(v.string(), v.null()),
    subject: v.string(),
    html: v.string(),
  },
  handler: async (ctx, { audit, resend, ...message }): Promise<ConfirmationSendResult> => {
    const sent = await sendEmail(ctx, {
      ...message,
      seed: { purpose: "confirmation-resend", ...resend },
    });

    if ("suppressed" in sent) return { status: "suppressed", reason: sent.suppressed };

    await appendAuditEntry(
      ctx,
      audit.actor,
      "Queued confirmation resend",
      [{ id: audit.registrationId, label: audit.attendeeName, changes: [] }],
      audit.eventId,
    );

    return { status: "sent" };
  },
});

export async function sendConfirmationResend(
  ctx: ActionCtx,
  target: ConfirmationResendTarget,
  audit?: Infer<typeof confirmationResendAudit>,
): Promise<ConfirmationSendResult> {
  const resend: ConfirmationResendReservation = await ctx.runMutation(
    internal.lib.confirmationResends.reserve,
    {
      eventId: target.eventId,
      email: target.email,
    },
  );

  return await ctx.runAction(internal.communications.emails.sendConfirmation, {
    accessToken: target.accessToken,
    resend,
    audit,
  });
}
