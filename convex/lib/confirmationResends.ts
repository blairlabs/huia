import { appendAuditEntry, auditActorValidator } from "@/convex/lib/auditLog";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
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
import { retryWriteConflicts } from "@/convex/lib/writeConflicts";
import { confirmationResendReservationValidator } from "@/convex/lib/emailSendSeed";
import type { ConfirmationResendReservation } from "@/convex/lib/emailSendSeed";

/** Target Registration details needed to reserve and resend a Ticket confirmation email. */
export type ConfirmationResendTarget = {
  eventId: Id<"events">;
  email: string;
  accessToken: string;
  /** Client-minted id of one ticket page click; a retry with it reuses that click's reservation. */
  requestId?: string;
};

/** Failure returned when a confirmation resend is refused by its cooldown or rolling 24-hour cap. */
export class ConfirmationResendRateLimitedError extends Data.TaggedError(
  "ConfirmationResendRateLimitedError",
)<{
  readonly operation: "reserveConfirmationResend";
  readonly reason: "Cooldown" | "DailyLimit";
  readonly eventId: Id<"events">;
  readonly retryAfterMs: number;
  readonly message: string;
}> {}

/** Failure returned when a confirmation resend targets an Event that no longer exists. */
export class ConfirmationResendEventNotFoundError extends Data.TaggedError(
  "ConfirmationResendEventNotFoundError",
)<{
  readonly operation: "reserveConfirmationResend";
  readonly reason: "EventNotFound";
  readonly eventId: Id<"events">;
  readonly message: string;
}> {}

/** Failure returned when the confirmation email for a reserved resend could not be handed off. */
export class ConfirmationDeliveryFailedError extends Data.TaggedError(
  "ConfirmationDeliveryFailedError",
)<{
  readonly operation: "sendConfirmationResend";
  readonly reason: "NotConfigured" | "Rejected" | "Unavailable";
  readonly eventId: Id<"events">;
  readonly message: string;
}> {}

/** Typed failures returned by `reserveConfirmationResend`. */
export type ConfirmationResendRefusal =
  | ConfirmationResendRateLimitedError
  | ConfirmationResendEventNotFoundError;

/** Typed failures returned by `sendConfirmationResend`. */
export type ConfirmationResendError = ConfirmationResendRefusal | ConfirmationDeliveryFailedError;

function rateLimitedResend(
  eventId: Id<"events">,
  reason: ConfirmationResendRateLimitedError["reason"],
  retryAfterMs: number,
): Result.Result<never, ConfirmationResendRateLimitedError> {
  return Result.fail(
    new ConfirmationResendRateLimitedError({
      operation: "reserveConfirmationResend",
      reason,
      eventId,
      retryAfterMs,
      message: `The confirmation resend was refused by its ${reason} limit (retry after ${retryAfterMs} ms).`,
    }),
  );
}

function missingResendEvent(
  eventId: Id<"events">,
): Result.Result<never, ConfirmationResendEventNotFoundError> {
  return Result.fail(
    new ConfirmationResendEventNotFoundError({
      operation: "reserveConfirmationResend",
      reason: "EventNotFound",
      eventId,
      message: `The confirmation resend was refused because Event ${eventId} no longer exists.`,
    }),
  );
}

function cooldownMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));

  return `Please wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} before emailing this ticket again`;
}

function rateLimitedResendMessage(error: ConfirmationResendRateLimitedError): string {
  switch (error.reason) {
    case "Cooldown":
      return cooldownMessage(error.retryAfterMs);
    case "DailyLimit":
      return "This ticket has been emailed too many times in the last 24 hours. Try again later.";
    default:
      return casesHandled(error.reason, "Unknown confirmation resend limit");
  }
}

function deliveryFailureKind(
  reason: ConfirmationDeliveryFailedError["reason"],
): "not-configured" | "rejected" | "unavailable" {
  switch (reason) {
    case "NotConfigured":
      return "not-configured";
    case "Rejected":
      return "rejected";
    case "Unavailable":
      return "unavailable";
    default:
      return casesHandled(reason, "Unknown confirmation delivery failure");
  }
}

/** Translate a refused or failed confirmation resend into the message shown to the Participant or Admin. */
export function confirmationResendFailureMessage(error: ConfirmationResendError): string {
  return Match.valueTags(error, {
    ConfirmationResendRateLimitedError: rateLimitedResendMessage,
    ConfirmationResendEventNotFoundError: () => "Event not found",
    ConfirmationDeliveryFailedError: (failed) =>
      confirmationFailureMessage(deliveryFailureKind(failed.reason)),
  });
}

/**
 * Answers a refused or failed confirmation resend inside its program, so `runConvexAction` does not
 * log it: a refusal is a normal answer, and `sendConfirmation` has already logged a failed send.
 */
export function answerConfirmationResendFailure(
  error: ConfirmationResendError,
): Effect.Effect<ConvexError<string>> {
  return Effect.succeed(new ConvexError(confirmationResendFailureMessage(error)));
}

/**
 * Reserves a confirmation resend slot for `(eventId, email)` at `now` (Unix milliseconds),
 * enforcing that pair's cooldown and 24-hour cap before incrementing the reservation count.
 * When `requestId` names the pair's latest reservation from the last 24 hours (Resend's
 * idempotency key retention), returns that reservation again without spending a slot.
 * A reservation without `requestId` clears the stored one.
 *
 * @returns `ConfirmationResendEventNotFoundError` when the Event is gone, or `ConfirmationResendRateLimitedError` when the cooldown or 24-hour cap applies. Nothing is written on failure.
 */
export async function reserveConfirmationResend(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  now: number,
  requestId?: string,
): Promise<Result.Result<ConfirmationResendReservation, ConfirmationResendRefusal>> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return missingResendEvent(eventId);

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
      lastRequestId: requestId,
    });

    return Result.succeed({ resendId, resendNumber: 1 });
  }

  if (
    requestId !== undefined &&
    existing.lastRequestId === requestId &&
    now - existing.lastRequestedAt < CONFIRMATION_RESEND_WINDOW_MS
  ) {
    return Result.succeed({ resendId: existing._id, resendNumber: existing.totalCount });
  }

  const cooldownEndsAt = existing.lastRequestedAt + CONFIRMATION_RESEND_COOLDOWN_MS;

  if (now < cooldownEndsAt) return rateLimitedResend(eventId, "Cooldown", cooldownEndsAt - now);

  const recentRequestTimes = existing.recentRequestTimes.filter(
    (requestedAt) => now - requestedAt <= CONFIRMATION_RESEND_WINDOW_MS,
  );

  if (recentRequestTimes.length >= CONFIRMATION_RESEND_DAILY_LIMIT) {
    const windowEndsAt = Math.min(...recentRequestTimes) + CONFIRMATION_RESEND_WINDOW_MS;

    return rateLimitedResend(eventId, "DailyLimit", windowEndsAt - now + 1);
  }

  const totalCount = existing.totalCount + 1;

  await ctx.db.patch("confirmationResends", existing._id, {
    lastRequestedAt: now,
    recentRequestTimes: [...recentRequestTimes, now],
    totalCount,
    lastRequestId: requestId,
  });

  return Result.succeed({ resendId: existing._id, resendNumber: totalCount });
}

const confirmationResendReserveOutcome = v.union(
  v.object({ kind: v.literal("reserved"), reservation: confirmationResendReservationValidator }),
  v.object({
    kind: v.literal("rate-limited"),
    reason: v.union(v.literal("Cooldown"), v.literal("DailyLimit")),
    retryAfterMs: v.number(),
  }),
  v.object({ kind: v.literal("event-not-found") }),
);

/** Internal mutation reserving a confirmation resend slot for `(eventId, email)` after normalising `email` at the current time, returning the reservation or why it was refused. A repeated `requestId` returns its first reservation. */
export const reserve = internalMutation({
  args: { eventId: v.id("events"), email: v.string(), requestId: v.optional(v.string()) },
  returns: confirmationResendReserveOutcome,
  handler: async (
    ctx,
    { eventId, email, requestId },
  ): Promise<Infer<typeof confirmationResendReserveOutcome>> =>
    Result.match(
      await reserveConfirmationResend(
        ctx,
        eventId,
        email.trim().toLowerCase(),
        Date.now(),
        requestId,
      ),
      {
        onSuccess: (reservation) => ({ kind: "reserved" as const, reservation }),
        onFailure: Match.valueTags({
          ConfirmationResendRateLimitedError: (error) => ({
            kind: "rate-limited" as const,
            reason: error.reason,
            retryAfterMs: error.retryAfterMs,
          }),
          ConfirmationResendEventNotFoundError: () => ({ kind: "event-not-found" as const }),
        }),
      },
    ),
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
      return "The confirmation email could not be sent because the email service rejected the request. Check the email address or contact the organisation.";
    case "unavailable":
      return "The confirmation email could not be sent because email delivery is temporarily unavailable. Try again shortly.";
    default:
      return casesHandled(kind, "Unknown confirmation failure kind");
  }
}

function deliveryFailedMessage(reason: ConfirmationDeliveryFailedError["reason"]): string {
  switch (reason) {
    case "NotConfigured":
      return "The confirmation resend used a resend slot but email is not configured.";
    case "Rejected":
      return "The confirmation resend used a resend slot but Resend rejected the email.";
    case "Unavailable":
      return "The confirmation resend used a resend slot but Resend was unavailable, so delivery is uncertain.";
    default:
      return casesHandled(reason, "Unknown confirmation delivery failure");
  }
}

function deliveryFailed(
  eventId: Id<"events">,
  reason: ConfirmationDeliveryFailedError["reason"],
): Effect.Effect<never, ConfirmationDeliveryFailedError> {
  return Effect.fail(
    new ConfirmationDeliveryFailedError({
      operation: "sendConfirmationResend",
      reason,
      eventId,
      message: deliveryFailedMessage(reason),
    }),
  );
}

/**
 * Reserves a rate-limited confirmation resend slot and dispatches the Ticket confirmation email, optionally logging `audit`.
 *
 * @returns `ConfirmationResendRateLimitedError` or `ConfirmationResendEventNotFoundError` when the resend is refused before sending, or `ConfirmationDeliveryFailedError` when the email could not be handed off.
 * @throws Dies with the rejection when a Convex mutation or action it runs rejects.
 */
export const sendConfirmationResend = Effect.fn("sendConfirmationResend")(function* (
  ctx: ActionCtx,
  target: ConfirmationResendTarget,
  audit?: Infer<typeof confirmationResendAudit>,
): Effect.fn.Return<ConfirmationSendResult, ConfirmationResendError> {
  const reserved: Infer<typeof confirmationResendReserveOutcome> = yield* Effect.promise(() =>
    retryWriteConflicts(() =>
      ctx.runMutation(internal.lib.confirmationResends.reserve, {
        eventId: target.eventId,
        email: target.email,
        requestId: target.requestId,
      }),
    ),
  );

  switch (reserved.kind) {
    case "reserved":
      break;
    case "rate-limited":
      return yield* Effect.fromResult(
        rateLimitedResend(target.eventId, reserved.reason, reserved.retryAfterMs),
      );
    case "event-not-found":
      return yield* Effect.fromResult(missingResendEvent(target.eventId));
    default:
      return casesHandled(reserved, "Unknown confirmation resend reservation");
  }

  const outcome = yield* Effect.promise(() =>
    ctx.runAction(internal.communications.emails.sendConfirmation, {
      accessToken: target.accessToken,
      resend: reserved.reservation,
      audit,
    }),
  );

  switch (outcome.kind) {
    case "sent":
      return { status: "sent", handoff: outcome.handoff };
    case "missing":
      return { status: "missing" };
    case "suppressed":
      return { status: "suppressed", reason: outcome.reason };
    case "not-configured":
      return yield* deliveryFailed(target.eventId, "NotConfigured");
    case "rejected":
      return yield* deliveryFailed(target.eventId, "Rejected");
    case "unavailable":
      return yield* deliveryFailed(target.eventId, "Unavailable");
    default:
      return casesHandled(outcome, "Unknown confirmation email outcome");
  }
});
