import { Data, Effect } from "effect";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

type ReconciledPayment = FunctionReturnType<typeof api.checkouts.actions.reconcilePayment>;

/** Expected failure when the payment reconciliation request rejects. */
export class PaymentReconciliationError extends Data.TaggedError("PaymentReconciliationError")<{
  readonly operation: "requestPaymentReconciliation";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Requests reconciliation of a Stripe Checkout session.
 *
 * @returns The reconciled payment outcome, or fails with `PaymentReconciliationError` carrying the rejection cause.
 */
export function requestPaymentReconciliation(
  reconcile: () => Promise<ReconciledPayment>,
): Effect.Effect<ReconciledPayment, PaymentReconciliationError> {
  return Effect.tryPromise({
    try: reconcile,
    catch: (cause) =>
      new PaymentReconciliationError({
        operation: "requestPaymentReconciliation",
        message: "Could not reconcile the payment. Check the payment status again shortly.",
        cause,
      }),
  });
}
