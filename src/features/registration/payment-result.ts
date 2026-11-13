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
  | { kind: "refunded" };

export type PaymentResultEvent =
  | { type: "reference-missing" }
  | { type: "status-received"; status: CheckoutStatus }
  | { type: "timed-out" };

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
  if (result.outcome.kind === "pending") {
    return { outcome: { kind: "failed" }, timedOut: true };
  }

  return { ...result, timedOut: true };
}

function receiveStatus(result: PaymentResultState, status: CheckoutStatus): PaymentResultState {
  if (
    result.outcome.kind === "missing-reference" ||
    result.outcome.kind === "completed-with-token" ||
    result.outcome.kind === "completed-emailed" ||
    result.outcome.kind === "refunded"
  ) {
    return result;
  }

  return { outcome: outcomeForCheckoutStatus(status, result.timedOut), timedOut: result.timedOut };
}

function outcomeForCheckoutStatus(status: CheckoutStatus, timedOut: boolean): PaymentOutcome {
  switch (status.status) {
    case "completed":
      return status.accessToken === undefined
        ? { kind: "completed-emailed" }
        : { kind: "completed-with-token", accessToken: status.accessToken };
    case "pending":
      return timedOut ? { kind: "failed" } : { kind: "pending" };
    case "expired":
    case "not_found":
      return { kind: "failed" };
    case "refunded":
      return { kind: "refunded" };
  }
}
