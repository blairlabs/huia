"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { renderBroadcastEmail } from "./emails/broadcast";
import { buildVariableMap, interpolate } from "./lib/templateVariables";
import {
  EMAIL_MAX_ATTEMPTS,
  emailBackoffMs,
  getEmailFromAddress,
  getResendClient,
  sendResendEmail,
} from "./lib/resendSend";

// Sends one recipient's copy of a campaign. The only channel-specific step: a
// future SMS channel adds a branch here. Retries with backoff by rescheduling
// itself, and records the terminal outcome via markDelivery so the campaign
// counters stay accurate.
export const sendOne = internalAction({
  args: {
    deliveryId: v.id("emailDeliveries"),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, { deliveryId, attempt = 0 }) => {
    const data = await ctx.runQuery(internal.communicationsData.sendData, { deliveryId });
    if (!data) {
      // Missing/unsubscribed since dispatch — nothing to send. Mark failed only
      // when the delivery is still pending (markDelivery guards double counting).
      await ctx.runMutation(internal.communicationsDispatch.markDelivery, {
        deliveryId,
        status: "failed",
        error: "Recipient no longer available",
        attempt,
      });
      return;
    }

    const vars = buildVariableMap(data.registration, data.fields);
    const subject = interpolate(data.subject, vars);
    const bodyText = interpolate(data.body, vars);

    try {
      const appUrl = process.env.APP_URL;
      if (!appUrl) throw new Error("APP_URL not set; cannot build unsubscribe link");
      const unsubscribeUrl = new URL(
        `/unsubscribe/${encodeURIComponent(data.registration.unsubscribeToken)}`,
        appUrl,
      ).toString();

      switch (data.channel) {
        case "email": {
          const resend = getResendClient();
          if (!resend) throw new Error("RESEND_API_KEY not set");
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
          });
          break;
        }
        default: {
          const unsupported: never = data.channel;
          throw new Error(`Unsupported channel: ${unsupported}`);
        }
      }
      await ctx.runMutation(internal.communicationsDispatch.markDelivery, {
        deliveryId,
        status: "sent",
        attempt,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Send failed";
      const nextAttempt = attempt + 1;
      if (nextAttempt < EMAIL_MAX_ATTEMPTS) {
        console.error("Broadcast send failed; retrying", { deliveryId, attempt, err });
        await ctx.scheduler.runAfter(emailBackoffMs(attempt), internal.communicationsSend.sendOne, {
          deliveryId,
          attempt: nextAttempt,
        });
        return;
      }
      console.error("Broadcast send failed; giving up", { deliveryId, attempt, err });
      await ctx.runMutation(internal.communicationsDispatch.markDelivery, {
        deliveryId,
        status: "failed",
        error: message,
        attempt: nextAttempt,
      });
    }
  },
});
