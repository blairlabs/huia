import { z } from "zod";
import type Stripe from "stripe";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";

const stripeObjectIdSchema = z
  .union([z.string(), z.object({ id: z.string() }).transform((value) => value.id)])
  .nullable();

/** Extracts the string ID from an unexpanded Stripe ID, an expanded object, or `null`. */
export function stripeObjectId(value: string | { id: string } | null): string | undefined {
  return stripeObjectIdSchema.parse(value) ?? undefined;
}

/**
 * Returns `true` when a Stripe Checkout session has status `"complete"` and payment status
 * `"paid"` or `"no_payment_required"`.
 */
export function isPaidSession(session: Stripe.Checkout.Session): boolean {
  return (
    session.status === "complete" &&
    (session.payment_status === "paid" || session.payment_status === "no_payment_required")
  );
}

/**
 * Runs the internal `complete` mutation for a paid Stripe Checkout session, or returns `null`
 * without mutating if the session is not yet paid.
 */
export async function completePaidSession(ctx: ActionCtx, session: Stripe.Checkout.Session) {
  if (!isPaidSession(session)) return null;

  return await ctx.runMutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: session.id,
    stripePaymentIntentId: stripeObjectId(session.payment_intent),
  });
}

/**
 * Applies a paid Stripe webhook session to its Checkout, throwing an `Error` for webhook retry if
 * the session belongs to this deployment but could not be completed, or ignoring sessions from
 * other deployments.
 */
export async function completeWebhookPayment(
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const completed = await completePaidSession(ctx, session);

  if (completed) return;

  const owned = await ctx.runQuery(internal.checkouts.lifecycle.ownsStripeSession, {
    stripeSessionId: session.id,
    checkoutId: session.metadata?.checkoutId,
    deployment: session.metadata?.huiaDeployment,
  });

  if (owned) {
    throw new Error(
      "Stripe payment could not be applied: checkout or event not found. Retry delivery.",
    );
  }

  console.info("Ignoring Stripe Checkout from another application or deployment", session.id);
}
