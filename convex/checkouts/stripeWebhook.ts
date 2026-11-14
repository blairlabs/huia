"use node";

import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { env, internalAction } from "@/convex/_generated/server";
import { getStripe } from "@/convex/checkouts/stripe";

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
        if (
          event.data.object.payment_status === "paid" ||
          event.data.object.payment_status === "no_payment_required"
        ) {
          await ctx.runMutation(internal.checkouts.lifecycle.complete, {
            stripeSessionId: event.data.object.id,
          });
        } else {
          await ctx.runMutation(internal.checkouts.lifecycle.markProcessing, {
            stripeSessionId: event.data.object.id,
          });
        }

        break;
      case "checkout.session.async_payment_succeeded":
        await ctx.runMutation(internal.checkouts.lifecycle.complete, {
          stripeSessionId: event.data.object.id,
        });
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
