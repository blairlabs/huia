import { ConvexError } from "convex/values";
import { z } from "zod";
import type Stripe from "stripe";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";

const stripeObjectIdSchema = z
  .union([z.string(), z.object({ id: z.string() }).transform((value) => value.id)])
  .nullable();

export function stripeObjectId(value: string | { id: string } | null): string | undefined {
  return stripeObjectIdSchema.parse(value) ?? undefined;
}

export function isPaidSession(session: Stripe.Checkout.Session): boolean {
  return (
    session.status === "complete" &&
    (session.payment_status === "paid" || session.payment_status === "no_payment_required")
  );
}

export async function completePaidSession(ctx: ActionCtx, session: Stripe.Checkout.Session) {
  if (!isPaidSession(session)) return null;

  return await ctx.runMutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: session.id,
    stripePaymentIntentId: stripeObjectId(session.payment_intent),
  });
}

export async function completeWebhookPayment(
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
): Promise<void> {
  const completed = await completePaidSession(ctx, session);

  if (completed) return;

  const owned = await ctx.runQuery(internal.checkouts.lifecycle.ownsStripeSession, {
    stripeSessionId: session.id,
    checkoutId: session.metadata?.checkoutId,
    deployment: session.metadata?.lecternDeployment,
  });

  if (owned) {
    throw new ConvexError(
      "Stripe payment could not be applied: Checkout or Event not found. Retry delivery.",
    );
  }

  console.info("Ignoring Stripe Checkout from another application or deployment", session.id);
}
