"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { renderBroadcastEmail } from "./emails/broadcast";
import { buildVariableMap, interpolate } from "./lib/templateVariables";
import {
  EMAIL_MAX_ATTEMPTS,
  emailBackoffMs,
  getEmailFromAddress,
  getResendClient,
  sendResendEmail,
} from "./lib/resendSend";

class PermanentSendError extends Error {}

type ReadySend = Extract<Awaited<ReturnType<typeof claimDelivery>>, { kind: "ready" }>;

async function claimDelivery(ctx: ActionCtx, deliveryId: Id<"emailDeliveries">, attempt: number) {
  return await ctx.runMutation(internal.communicationsDispatch.claimDelivery, {
    deliveryId,
    attempt,
  });
}

async function markDelivery(
  ctx: ActionCtx,
  args: {
    deliveryId: Id<"emailDeliveries">;
    status: "sent" | "failed" | "skipped";
    attempt: number;
    error?: string;
  },
) {
  await ctx.runMutation(internal.communicationsDispatch.markDelivery, args);
}

async function sendReadyEmail(deliveryId: Id<"emailDeliveries">, data: ReadySend) {
  const appUrl = process.env.APP_URL;
  if (!appUrl) {
    throw new PermanentSendError("APP_URL is not configured");
  }

  const vars = buildVariableMap(data.registration, data.fields);
  const subject = interpolate(data.subject, vars);
  const bodyText = interpolate(data.body, vars);
  const unsubscribeUrl = new URL(
    `/unsubscribe/${encodeURIComponent(data.unsubscribeToken)}`,
    appUrl,
  ).toString();

  switch (data.channel) {
    case "email": {
      const resend = getResendClient();
      if (!resend) {
        throw new PermanentSendError("RESEND_API_KEY is not configured");
      }
      const html = await renderBroadcastEmail({
        subject,
        bodyText,
        orgName: data.orgName,
        eventName: data.eventName,
        unsubscribeUrl,
      });
      await sendResendEmail(resend, {
        from: getEmailFromAddress(),
        to: data.registration.attendeeEmail,
        replyTo: data.contactEmail ?? undefined,
        subject,
        html,
        idempotencyKey: `email-delivery-${deliveryId}`,
      });
      break;
    }
    default: {
      const unsupported: never = data.channel;
      throw new PermanentSendError(`Unsupported channel: ${unsupported}`);
    }
  }
}

// Sends one recipient's copy of a campaign. The only channel-specific step: a
// future SMS channel adds a branch here. Retries with backoff by rescheduling
// itself, and records the terminal outcome via markDelivery so the campaign
// counters stay accurate. The whole attempt is in try/catch so a failed
// claim/mark cannot leave the delivery pending forever.
export const sendOne = internalAction({
  args: {
    deliveryId: v.id("emailDeliveries"),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, { deliveryId, attempt = 0 }) => {
    try {
      const prepared = await claimDelivery(ctx, deliveryId, attempt);
      if (prepared.kind !== "ready") return;

      await sendReadyEmail(deliveryId, prepared);
      await markDelivery(ctx, { deliveryId, status: "sent", attempt });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Send failed";
      const permanent = err instanceof PermanentSendError;
      const nextAttempt = attempt + 1;
      if (!permanent && nextAttempt < EMAIL_MAX_ATTEMPTS) {
        console.error("Broadcast send failed; retrying", { deliveryId, attempt, err });
        await ctx.scheduler.runAfter(emailBackoffMs(attempt), internal.communicationsSend.sendOne, {
          deliveryId,
          attempt: nextAttempt,
        });
        return;
      }
      console.error("Broadcast send failed; giving up", { deliveryId, attempt, err });
      await markDelivery(ctx, {
        deliveryId,
        status: "failed",
        error: message,
        attempt: permanent ? attempt : nextAttempt,
      });
    }
  },
});
