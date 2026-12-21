import type { FunctionReturnType } from "convex/server";

import type { api } from "@/convex/_generated/api";
import { casesHandled } from "@/shared/defects";

/** Checkout status returned by the server's payment-status query. */
export type CheckoutStatus = FunctionReturnType<typeof api.checkouts.lifecycle.statusBySession>;

/** Payment result shown on the success page, distinguishing ticket-token, emailed-ticket, pending, failed, unavailable and refund states. */
export type PaymentOutcome =
  | { kind: "missing-reference" }
  | { kind: "loading" }
  | { kind: "pending" }
  | { kind: "completed-with-token"; accessToken: string }
  | { kind: "completed-emailed" }
  | { kind: "failed" }
  | { kind: "unavailable" }
  | { kind: "refunded" }
  | { kind: "refund-failed" };

/** Input event for the payment result reducer, covering reference absence, status updates, timeouts and Stripe reconciliation. */
export type PaymentResultEvent =
  | { type: "reference-missing" }
  | { type: "status-received"; status: CheckoutStatus }
  | { type: "timed-out" }
  | {
      type: "reconciled";
      outcome: "pending" | "completed" | "refunded" | "failed" | "unavailable" | "refund-failed";
    };

/** Payment result state holding the current outcome and whether the success page has timed out waiting. */
export type PaymentResultState = {
  outcome: PaymentOutcome;
  timedOut: boolean;
};

/** Payment outcome excluding loading and missing-reference states, for rendering a settled result. */
export type SettledPaymentOutcome = Exclude<
  PaymentOutcome,
  { kind: "loading" | "missing-reference" }
>;

/** Start loading when a payment reference is present, otherwise return the missing-reference state. */
export function initialPaymentResultState(hasReference: boolean): PaymentResultState {
  const loading: PaymentResultState = { outcome: { kind: "loading" }, timedOut: false };

  return hasReference ? loading : reducePaymentResult(loading, { type: "reference-missing" });
}

/** Apply a payment result event: a status update preserves a completed outcome, only lets a refunded one yield to a failed refund, and never returns a settled outcome to pending; a reconciled answer only settles a pending outcome, and `"completed"` leaves it for the status query; timeouts flag the wait without changing the outcome, and `reference-missing` resets the state. */
export function reducePaymentResult(
  result: PaymentResultState,
  event: PaymentResultEvent,
): PaymentResultState {
  switch (event.type) {
    case "reconciled":
      if (event.outcome === "completed" || result.outcome.kind !== "pending") return result;

      return { ...result, outcome: { kind: event.outcome } };
    case "reference-missing":
      return { outcome: { kind: "missing-reference" }, timedOut: false };
    case "timed-out":
      return timeout(result);
    case "status-received":
      return receiveStatus(result, event.status);
    default:
      return casesHandled(event);
  }
}

/** Whether the outcome represents a completed Checkout, with either a ticket token or the confirmation email. */
export function isCompletedPaymentOutcome(outcome: PaymentOutcome): boolean {
  return outcome.kind === "completed-with-token" || outcome.kind === "completed-emailed";
}

function timeout(result: PaymentResultState): PaymentResultState {
  return { ...result, timedOut: true };
}

function receiveStatus(result: PaymentResultState, status: CheckoutStatus): PaymentResultState {
  if (
    result.outcome.kind === "missing-reference" ||
    result.outcome.kind === "completed-with-token" ||
    result.outcome.kind === "completed-emailed" ||
    (result.outcome.kind === "refunded" && status.status !== "refund-failed")
  ) {
    return result;
  }

  const outcome = outcomeForCheckoutStatus(status);

  if (outcome.kind === "pending" && result.outcome.kind !== "loading") return result;

  return { ...result, outcome };
}

function outcomeForCheckoutStatus(status: CheckoutStatus): PaymentOutcome {
  switch (status.status) {
    case "completed":
      return status.accessToken === undefined
        ? { kind: "completed-emailed" }
        : { kind: "completed-with-token", accessToken: status.accessToken };
    case "unavailable":
      return { kind: "unavailable" };
    case "pending":
      return { kind: "pending" };
    case "expired":
    case "not_found":
      return { kind: "pending" };
    case "refunded":
      return { kind: "refunded" };
    case "refund-failed":
      return { kind: "refund-failed" };
    default:
      return casesHandled(status);
  }
}
