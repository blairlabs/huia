/** Stripe events requested when deployment setup creates a webhook endpoint. */
export const STRIPE_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
] as const;

/** Endpoint path shared by the Convex HTTP router and Stripe webhook registration. */
export const STRIPE_WEBHOOK_PATH = "/webhooks/stripe";
