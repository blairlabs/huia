import { appendAuditEntry, auditActorValidator } from "@/convex/lib/auditLog";
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx } from "@/convex/_generated/server";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import {
  CONFIRMATION_RESEND_COOLDOWN_MS,
  CONFIRMATION_RESEND_DAILY_LIMIT,
  CONFIRMATION_RESEND_WINDOW_MS,
} from "@/shared/limits";
import {
  confirmationResendReservationValidator,
  type ConfirmationResendReservation,
} from "@/convex/lib/emailSendSeed";

/** Target Registration details needed to reserve and resend a Ticket confirmation email. */
export type ConfirmationResendTarget = {
  eventId: Id<"events">;
  email: string;
  accessToken: string;
};

function cooldownMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  return `Please wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} before emailing this ticket again`;
}

/**
 * Reserves a confirmation resend slot for `(eventId, email)` at `now` (Unix milliseconds),
 * enforcing that pair's cooldown and 24-hour cap before incrementing the reservation count.
 */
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

/** Internal mutation reserving a confirmation resend slot for `(eventId, email)` after normalising `email` at the current time. */
export const reserve = internalMutation({
  args: { eventId: v.id("events"), email: v.string() },
  returns: confirmationResendReservationValidator,
  handler: async (ctx, { eventId, email }) =>
    await reserveConfirmationResend(ctx, eventId, email.trim().toLowerCase(), Date.now()),
});

/** Convex validator for confirmation resend audit metadata recorded when an Admin resends a Ticket confirmation. */
export const confirmationResendAudit = v.object({
  actor: auditActorValidator,
  eventId: v.id("events"),
  registrationId: v.id("registrations"),
  attendeeName: v.string(),
});

/** Internal mutation appending an audit log entry when an Admin queues a confirmation email resend. */
export const recordMemberResend = internalMutation({
  args: { audit: confirmationResendAudit },
  returns: v.null(),
  handler: async (ctx, { audit }) => {
    await appendAuditEntry(
      ctx,
      audit.actor,
      "Queued confirmation resend",
      [{ id: audit.registrationId, label: audit.attendeeName, changes: [] }],
      audit.eventId,
    );

    return null;
  },
});

/** Translate a failed `sendConfirmation` outcome kind into a safe caller-facing message. */
export function confirmationFailureMessage(
  kind: "not-configured" | "rejected" | "unavailable",
): string {
  switch (kind) {
    case "not-configured":
      return "Email delivery is not configured";
    case "rejected":
      return "The confirmation email could not be sent because the email service rejected the request. Check the email address or contact the Organisation.";
    case "unavailable":
      return "The confirmation email could not be sent because email delivery is temporarily unavailable. Try again shortly.";
    default:
      return casesHandled(kind, "Unknown confirmation failure kind");
  }
}

/**
 * Reserves a rate-limited confirmation resend slot and dispatches the Ticket confirmation email, optionally logging `audit`.
 *
 * @throws {ConvexError} When the resend cooldown or daily cap is exceeded, or when confirmation email delivery fails.
 */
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

  const outcome = await ctx.runAction(internal.communications.emails.sendConfirmation, {
    accessToken: target.accessToken,
    resend,
    audit,
  });

  switch (outcome.kind) {
    case "sent":
      return { status: "sent", handoff: outcome.handoff };
    case "missing":
      return { status: "missing" };
    case "suppressed":
      return { status: "suppressed", reason: outcome.reason };
    case "not-configured":
    case "rejected":
    case "unavailable":
      throw new ConvexError(confirmationFailureMessage(outcome.kind));
    default:
      return casesHandled(outcome, "Unknown confirmation email outcome");
  }
}
