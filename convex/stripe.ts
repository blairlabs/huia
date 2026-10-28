"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";
import { getStripe } from "./lib/stripe";

// Checkout sessions are created on the account that owns STRIPE_SECRET_KEY, so
// checkout.session.* events are delivered to that account's endpoint and
// STRIPE_WEBHOOK_SECRET is its signing secret.
export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  handler: async (ctx, { payload, signature }): Promise<boolean> => {
    const secret = env.STRIPE_WEBHOOK_SECRET;

    if (!secret) {
      console.error("STRIPE_WEBHOOK_SECRET not configured");

      return false;
    }

    const stripe = getStripe();
    let event;

    try {
      event = await stripe.webhooks.constructEventAsync(payload, signature, secret);
    } catch (err) {
      console.error("Invalid Stripe webhook signature", err);

      return false;
    }

    switch (event.type) {
      case "checkout.session.completed":
        // For delayed/async payment methods this fires while payment_status is
        // still "unpaid"/"processing"; only register once funds are captured.
        // Async methods are finalised by async_payment_succeeded below, and
        // keep their seat hold until then.
        if (
          event.data.object.payment_status === "paid" ||
          event.data.object.payment_status === "no_payment_required"
        ) {
          await ctx.runMutation(internal.checkouts.complete, {
            stripeSessionId: event.data.object.id,
          });
        } else {
          await ctx.runMutation(internal.checkouts.markProcessing, {
            stripeSessionId: event.data.object.id,
          });
        }

        break;
      case "checkout.session.async_payment_succeeded":
        await ctx.runMutation(internal.checkouts.complete, {
          stripeSessionId: event.data.object.id,
        });
        break;
      case "checkout.session.expired":
        await ctx.runMutation(internal.checkouts.release, {
          stripeSessionId: event.data.object.id,
          reason: "expired",
        });
        break;
      case "checkout.session.async_payment_failed":
        await ctx.runMutation(internal.checkouts.release, {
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
