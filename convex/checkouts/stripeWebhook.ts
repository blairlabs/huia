"use node";

import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { env, internalAction } from "@/convex/_generated/server";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import {
  completePaidSession,
  completeWebhookPayment,
  stripeObjectId,
} from "@/convex/checkouts/stripeCompletion";
import { getStripe } from "@/convex/checkouts/stripe";

/**
 * Verifies a Stripe webhook signature (returning `false` if invalid) and dispatches
 * `charge.dispute.*` and `checkout.session.*` events to record Payment disputes, complete paid
 * Checkouts, extend async-payment holds, or release expired and failed Checkouts.
 */
export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { payload, signature }): Promise<boolean> => {
    const secret = env.STRIPE_WEBHOOK_SECRET;

    if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not configured");

    const stripe = getStripe();
    let event;

    try {
      event = await stripe.webhooks.constructEventAsync(payload, signature, secret);
    } catch (err) {
      console.error("Invalid Stripe webhook signature", err);

      return false;
    }

    // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- Stripe.Event.Type is an open vendor union; unhandled events are acknowledged
    switch (event.type) {
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed": {
        const dispute = await stripe.disputes.retrieve(event.data.object.id);
        const parsedStatus = disputeStatusSchema.safeParse(dispute.status);

        if (!parsedStatus.success) break;
        const status = parsedStatus.data;
        let paymentIntentId = stripeObjectId(dispute.payment_intent);

        if (!paymentIntentId) {
          const chargeId = stripeObjectId(dispute.charge);
          const charge = await stripe.charges.retrieve(chargeId ?? "");
          paymentIntentId = stripeObjectId(charge.payment_intent);
        }

        let checkoutId = await ctx.runQuery(internal.checkouts.disputes.findDisputeCheckout, {
          stripePaymentIntentId: paymentIntentId,
        });

        if (!checkoutId && paymentIntentId) {
          const sessions = await stripe.checkout.sessions.list({
            payment_intent: paymentIntentId,
            limit: 1,
          });

          const session = sessions.data[0];

          if (session) {
            checkoutId = await ctx.runQuery(internal.checkouts.disputes.findDisputeCheckout, {
              stripeSessionId: session.id,
            });

            if (checkoutId && session.payment_status === "paid")
              await completePaidSession(ctx, session);
          }
        }

        await ctx.runMutation(internal.checkouts.disputes.recordDispute, {
          stripeDisputeId: dispute.id,
          stripePaymentIntentId: paymentIntentId,
          checkoutId,
          status,
          amountCents: dispute.amount,
        });
        break;
      }

      case "checkout.session.completed":
        if (
          event.data.object.payment_status === "paid" ||
          event.data.object.payment_status === "no_payment_required"
        ) {
          await completeWebhookPayment(ctx, event.data.object);
        } else {
          await ctx.runMutation(internal.checkouts.lifecycle.markProcessing, {
            stripeSessionId: event.data.object.id,
          });
        }

        break;
      case "checkout.session.async_payment_succeeded":
        await completeWebhookPayment(ctx, event.data.object);
        break;

      case "checkout.session.expired":
        await ctx.runMutation(internal.checkouts.lifecycle.release, {
          stripeSessionId: event.data.object.id,
          reason: "expired",
        });
        break;
      case "checkout.session.async_payment_failed":
        await ctx.runMutation(internal.checkouts.lifecycle.release, {
          stripeSessionId: event.data.object.id,
          reason: "async_payment_failed",
        });
        break;
      default:
        break;
    }

    return true;
  },
});
