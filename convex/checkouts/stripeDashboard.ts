function isLiveStripeKey(stripeSecretKey: string | undefined): boolean {
  return (
    stripeSecretKey?.startsWith("sk_live_") === true ||
    stripeSecretKey?.startsWith("rk_live_") === true
  );
}

/**
 * Builds the Stripe Dashboard payment URL for `paymentIntentId`, using live mode when
 * `stripeSecretKey` starts with `sk_live_` or `rk_live_` and test mode otherwise.
 */
export function stripePaymentDashboardUrl(
  paymentIntentId: string,
  stripeSecretKey: string | undefined,
): string {
  const mode = isLiveStripeKey(stripeSecretKey) ? "" : "test/";

  return `https://dashboard.stripe.com/${mode}payments/${paymentIntentId}`;
}
