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
