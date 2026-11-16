import type { FunctionReturnType } from "convex/server";

import type { api } from "@/convex/_generated/api";

export type CheckoutStatus = FunctionReturnType<typeof api.checkouts.lifecycle.statusBySession>;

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

export type PaymentResultEvent =
  | { type: "reference-missing" }
  | { type: "status-received"; status: CheckoutStatus }
  | { type: "timed-out" }
  | {
      type: "reconciled";
      outcome: "pending" | "completed" | "refunded" | "failed" | "unavailable" | "refund-failed";
    };

export type PaymentResultState = {
  outcome: PaymentOutcome;
  timedOut: boolean;
};

export type SettledPaymentOutcome = Exclude<
  PaymentOutcome,
  { kind: "loading" | "missing-reference" }
>;

export function initialPaymentResultState(hasReference: boolean): PaymentResultState {
  const loading: PaymentResultState = { outcome: { kind: "loading" }, timedOut: false };

  return hasReference ? loading : reducePaymentResult(loading, { type: "reference-missing" });
}

export function reducePaymentResult(
  result: PaymentResultState,
  event: PaymentResultEvent,
): PaymentResultState {
  switch (event.type) {
    case "reconciled":
      if (
        event.outcome === "completed" ||
        isCompletedPaymentOutcome(result.outcome) ||
        (result.outcome.kind === "refunded" && event.outcome !== "refund-failed")
      )
        return result;

      return { ...result, outcome: { kind: event.outcome } };
    case "reference-missing":
      return { outcome: { kind: "missing-reference" }, timedOut: false };
    case "timed-out":
      return timeout(result);
    case "status-received":
      return receiveStatus(result, event.status);
  }
}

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

  return { outcome: outcomeForCheckoutStatus(status), timedOut: result.timedOut };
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
  }
}
