"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { getAppUrl, getStripe } from "./lib/stripe";

export const createAccountLink = action({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }): Promise<{ url: string }> => {
    const details = await ctx.runQuery(internal.organizations.getConnectDetails, { orgId });
    if (!details) throw new ConvexError("Organisation not found");

    const stripe = getStripe();
    let stripeAccountId = details.stripeAccountId;

    if (!stripeAccountId) {
      const account = await stripe.accounts.create({
        type: "standard",
        country: "NZ",
        email: details.ownerEmail,
      });
      stripeAccountId = account.id;
      await ctx.runMutation(internal.organizations.setStripeAccountId, {
        orgId,
        stripeAccountId,
      });
    }

    const appUrl = getAppUrl();
    const link = await stripe.accountLinks.create({
      account: stripeAccountId,
      type: "account_onboarding",
      refresh_url: `${appUrl}/dashboard/${details.slug}/settings?stripe=refresh`,
      return_url: `${appUrl}/dashboard/${details.slug}/settings?stripe=return`,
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
    const account = await stripe.accounts.retrieve(stripeAccountId);
    await ctx.runMutation(internal.organizations.updateStripeStatus, {
      stripeAccountId,
      chargesEnabled: account.charges_enabled ?? false,
      payoutsEnabled: account.payouts_enabled ?? false,
      detailsSubmitted: account.details_submitted ?? false,
    });
  },
});
