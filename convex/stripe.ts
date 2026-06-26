"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { getStripe } from "./lib/stripe";

export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  handler: async (ctx, { payload, signature }): Promise<boolean> => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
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
        // Async methods are finalised by async_payment_succeeded below.
        if (event.data.object.payment_status === "paid") {
          await ctx.runMutation(internal.checkouts.complete, {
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
      case "account.updated": {
        const account = event.data.object;
        await ctx.runMutation(internal.organizations.updateStripeStatus, {
          stripeAccountId: account.id,
          chargesEnabled: account.charges_enabled ?? false,
          payoutsEnabled: account.payouts_enabled ?? false,
          detailsSubmitted: account.details_submitted ?? false,
        });
        break;
      }
      default:
        break;
    }

    return true;
  },
});
