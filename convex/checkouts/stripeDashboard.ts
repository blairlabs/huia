function isLiveStripeKey(stripeSecretKey: string | undefined): boolean {
  return (
    stripeSecretKey?.startsWith("sk_live_") === true ||
    stripeSecretKey?.startsWith("rk_live_") === true
  );
}

export function stripePaymentDashboardUrl(
  paymentIntentId: string,
  stripeSecretKey: string | undefined,
): string {
  const mode = isLiveStripeKey(stripeSecretKey) ? "" : "test/";

  return `https://dashboard.stripe.com/${mode}payments/${paymentIntentId}`;
}
