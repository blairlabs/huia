"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { getAppUrl } from "./lib/appUrl";
import { getStripe } from "./lib/stripe";

export const createAccountLink = action({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }): Promise<{ url: string }> => {
    const details = await ctx.runQuery(internal.organizations.getConnectDetails, { orgId });
    if (!details) throw new ConvexError("Organisation not found");

    const stripe = getStripe();
    let stripeAccountId = details.stripeAccountId;

    if (!stripeAccountId) {
      // Accounts v2: the org is the merchant of record for direct charges, so it
      // gets a Merchant configuration with the `card_payments` capability and a
      // full Stripe dashboard. Stripe collects requirements and owns fees/losses
      // (the SaaS direct-charge defaults).
      const account = await stripe.v2.core.accounts.create(
        {
          contact_email: details.ownerEmail,
          dashboard: "full",
          identity: { country: "NZ" },
          defaults: {
            currency: "nzd",
            responsibilities: {
              fees_collector: "stripe",
              losses_collector: "stripe",
            },
          },
          configuration: {
            merchant: {
              capabilities: { card_payments: { requested: true } },
            },
          },
        },
        // Keying on the org makes concurrent/retried calls return the same
        // account instead of creating duplicates.
        { idempotencyKey: `connect-account-${orgId}` },
      );
      // Compare-and-set: if another concurrent call already stored an id, keep
      // it and adopt the persisted account so we never overwrite a winner.
      stripeAccountId = await ctx.runMutation(internal.organizations.setStripeAccountId, {
        orgId,
        stripeAccountId: account.id,
      });
    }

    const appUrl = getAppUrl();
    const link = await stripe.v2.core.accountLinks.create({
      account: stripeAccountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          configurations: ["merchant"],
          refresh_url: `${appUrl}/dashboard/${details.slug}/settings?stripe=refresh`,
          return_url: `${appUrl}/dashboard/${details.slug}/settings?stripe=return`,
        },
      },
    });

    if (!link.url) throw new ConvexError("Could not create Stripe onboarding link");
    return { url: link.url };
  },
});

export const refreshAccountStatus = action({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const stripeAccountId = await ctx.runQuery(internal.organizations.getStripeAccountId, {
      orgId,
    });
    if (!stripeAccountId) return;

    const stripe = getStripe();
    const account = await stripe.v2.core.accounts.retrieve(stripeAccountId, {
      include: ["configuration.merchant"],
    });
    await ctx.runMutation(internal.organizations.updateStripeStatus, {
      stripeAccountId,
      paymentsEnabled:
        account.configuration?.merchant?.capabilities?.card_payments?.status === "active",
    });
  },
});
