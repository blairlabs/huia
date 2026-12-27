import type Stripe from "stripe";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";
import { stripeObjectId } from "@/convex/checkouts/stripe";
import type { CompletionOutcome } from "@/convex/checkouts/lifecycle";
import { casesHandled } from "@/shared/defects";
import { writeLog } from "@/convex/lib/log";

/** Failure returned when a paid Stripe Checkout session belongs to this deployment but its Checkout or Event is missing, so Stripe should redeliver the webhook. */
export class StripePaymentNotAppliedError extends Data.TaggedError("StripePaymentNotAppliedError")<{
  readonly operation: "completeWebhookPayment";
  readonly reason: "CheckoutMissing" | "EventMissing";
  readonly stripeSessionId: string;
  readonly message: string;
}> {}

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
 * Runs the internal `complete` mutation for a paid Stripe Checkout session. Returns `null` for one
 * that is not yet paid, extending the Checkout's hold when its delayed payment is still settling.
 */
export async function completePaidSession(
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
): Promise<CompletionOutcome | null> {
  if (!isPaidSession(session)) {
    if (session.status === "complete") {
      await ctx.runMutation(internal.checkouts.lifecycle.markProcessing, {
        stripeSessionId: session.id,
      });
    }

    return null;
  }

  return await ctx.runMutation(internal.checkouts.lifecycle.complete, {
    stripeSessionId: session.id,
    stripePaymentIntentId: stripeObjectId(session.payment_intent),
  });
}

function isAppliedCompletion(completed: CompletionOutcome): boolean {
  switch (completed.kind) {
    case "registered":
    case "refunded":
    case "already-completed":
      return true;
    case "checkout-missing":
    case "event-missing":
      return false;
    default:
      return casesHandled(completed);
  }
}

/**
 * Applies a paid Stripe webhook session to its Checkout, ignoring sessions from other
 * deployments.
 *
 * @returns `StripePaymentNotAppliedError` when the session belongs to this deployment but could not be completed.
 */
export async function completeWebhookPayment(
  ctx: ActionCtx,
  session: Stripe.Checkout.Session,
): Promise<Result.Result<void, StripePaymentNotAppliedError>> {
  const completed = await completePaidSession(ctx, session);

  if (completed && isAppliedCompletion(completed)) return Result.succeed(undefined);

  const owned = await ctx.runQuery(internal.checkouts.lifecycle.ownsStripeSession, {
    stripeSessionId: session.id,
    checkoutId: session.metadata?.checkoutId,
    deployment: session.metadata?.huiaDeployment,
  });

  if (owned) {
    return Result.fail(
      new StripePaymentNotAppliedError({
        operation: "completeWebhookPayment",
        reason: completed?.kind === "event-missing" ? "EventMissing" : "CheckoutMissing",
        stripeSessionId: session.id,
        message:
          "Stripe payment could not be applied: checkout or event not found. Retry delivery.",
      }),
    );
  }

  writeLog("info", "Ignoring Stripe Checkout from another application or deployment", {
    stripeSessionId: session.id,
  });

  return Result.succeed(undefined);
}
