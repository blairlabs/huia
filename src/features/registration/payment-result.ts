import type { FunctionReturnType } from "convex/server";

import type { api } from "@/convex/_generated/api";

export type CheckoutStatus = FunctionReturnType<typeof api.checkouts.lifecycle.statusBySession>;

export type PaymentResultState =
  | { status: "missing-reference" }
  | { status: "loading" }
  | { status: "pending" }
  | { status: "completed-with-token"; accessToken: string }
  | { status: "completed-emailed" }
  | { status: "failed" }
  | { status: "refunded" };

export type PaymentResultEvent =
  | { type: "reference-missing" }
  | { type: "status-received"; status: CheckoutStatus }
  | { type: "timed-out" };

export type PaymentResult = {
  state: PaymentResultState;
  timedOut: boolean;
};

export type SettledPaymentResult = Exclude<
  PaymentResultState,
  { status: "loading" | "missing-reference" }
>;

export function initialPaymentResult(hasReference: boolean): PaymentResult {
  const loading: PaymentResult = { state: { status: "loading" }, timedOut: false };

  return hasReference ? loading : reducePaymentResult(loading, { type: "reference-missing" });
}

export function reducePaymentResult(
  result: PaymentResult,
  event: PaymentResultEvent,
): PaymentResult {
  switch (event.type) {
    case "reference-missing":
      return { state: { status: "missing-reference" }, timedOut: false };
    case "timed-out":
      return timeout(result);
    case "status-received":
      return receiveStatus(result, event.status);
  }
}

export function isCompletedPaymentResult(state: PaymentResultState): boolean {
  return state.status === "completed-with-token" || state.status === "completed-emailed";
}

function timeout(result: PaymentResult): PaymentResult {
  if (result.state.status === "pending") {
    return { state: { status: "failed" }, timedOut: true };
  }

  return { ...result, timedOut: true };
}

function receiveStatus(result: PaymentResult, status: CheckoutStatus): PaymentResult {
  if (
    result.state.status === "missing-reference" ||
    result.state.status === "completed-with-token" ||
    result.state.status === "completed-emailed" ||
    result.state.status === "refunded"
  ) {
    return result;
  }

  return { state: stateForCheckoutStatus(status, result.timedOut), timedOut: result.timedOut };
}

function stateForCheckoutStatus(status: CheckoutStatus, timedOut: boolean): PaymentResultState {
  switch (status.status) {
    case "completed":
      return status.accessToken === undefined
        ? { status: "completed-emailed" }
        : { status: "completed-with-token", accessToken: status.accessToken };
    case "pending":
      return timedOut ? { status: "failed" } : { status: "pending" };
    case "expired":
    case "not_found":
      return { status: "failed" };
    case "refunded":
      return { status: "refunded" };
  }
}
