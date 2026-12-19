import { Data, Result } from "effect";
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
 * Requests reconciliation of a Stripe Checkout session, translating a rejected request into a
 * `PaymentReconciliationError`.
 *
 * @returns The reconciled payment outcome, or fails with `PaymentReconciliationError` carrying the rejection cause.
 */
export async function requestPaymentReconciliation(
  reconcile: () => Promise<ReconciledPayment>,
): Promise<Result.Result<ReconciledPayment, PaymentReconciliationError>> {
  try {
    return Result.succeed(await reconcile());
  } catch (cause) {
    return Result.fail(
      new PaymentReconciliationError({
        operation: "requestPaymentReconciliation",
        message: "Could not reconcile the payment. Check the payment status again shortly.",
        cause,
      }),
    );
  }
}

/**
 * Creates a reporter for one automatic polling window that forwards only the first
 * `PaymentReconciliationError` cause to `report`, so a persistent outage yields one event.
 */
export function createFirstFailureReporter(
  report: (cause: unknown) => void,
): (failure: PaymentReconciliationError) => void {
  let reported = false;

  return (failure) => {
    if (reported) return;

    reported = true;
    report(failure.cause);
  };
}
