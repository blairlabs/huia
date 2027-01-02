import { ConvexError, v } from "convex/values";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import {
  answerConfirmationResendFailure,
  sendConfirmationResend,
} from "@/convex/lib/confirmationResends";
import { ticketAction } from "@/convex/lib/functions";
import { generateTotp, totpExpiresAt } from "@/convex/lib/totp";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { getActiveCheckInSession, isTicketCheckedInForSession } from "@/shared/check-in-sessions";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { casesHandled } from "@/shared/defects";
import { rollingTicketPayload } from "@/shared/rolling-ticket-payload";
import { sendAttemptIdSchema } from "@/shared/send-attempt-id";

/**
 * Re-send the confirmation email for the Ticket addressed by `accessToken`, enforcing resend cooldown and daily limits. A retry with the same `requestId` reuses the first reservation, so it spends no further slot and Resend dedupes the email.
 *
 * This module is separate from `tickets.ts` because `runConvexAction` pulls in `effect/http`, which would double the bundle that serves the public ticket page.
 *
 * @throws {ConvexError} When `requestId` is not a UUID, the resend is refused by its cooldown or 24-hour cap, the Event is gone, or the email could not be handed off.
 */
export const resendConfirmation = ticketAction({
  args: { requestId: v.string() },
  handler: async (ctx, args): Promise<ConfirmationSendResult> =>
    await runConvexAction(
      sendConfirmationResend(ctx, {
        eventId: ctx.ticket.eventId,
        email: ctx.registration.attendeeEmail,
        accessToken: ctx.ticket.accessToken,
        requestId: parseOrThrow(sendAttemptIdSchema, args.requestId),
      }).pipe(Effect.catch(answerConfirmationResendFailure)),
      casesHandled,
    ),
});

/** Issue a Rolling QR code payload and expiry timestamp for an unrestricted Ticket, returning `null` payload and expiry if already checked into the active Check-in session. */
export const issueRollingQrPayload = ticketAction({
  args: {},
  returns: v.object({
    payload: v.union(v.string(), v.null()),
    expiresAt: v.union(v.number(), v.null()),
    serverTime: v.number(),
  }),
  handler: async (
    ctx,
  ): Promise<{
    payload: string | null;
    expiresAt: number | null;
    serverTime: number;
  }> => {
    const { ticket, event } = ctx;

    if (ticket.restriction) throw new ConvexError("Ticket not found");

    return await runConvexAction(
      Effect.gen(function* () {
        const serverTime = yield* Clock.currentTimeMillis;
        const activeSession = getActiveCheckInSession(event);

        if (isTicketCheckedInForSession(ticket.checkIns, activeSession.id)) {
          return { payload: null, expiresAt: null, serverTime };
        }

        const otp = yield* Effect.promise(() => generateTotp(ticket.totpSecret, serverTime));

        return {
          payload: rollingTicketPayload(ticket._id, otp),
          expiresAt: totpExpiresAt(serverTime),
          serverTime,
        };
      }),
      casesHandled,
    );
  },
});
