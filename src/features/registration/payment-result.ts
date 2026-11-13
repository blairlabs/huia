import type { FunctionReturnType } from "convex/server";

import type { api } from "@/convex/_generated/api";

export type CheckoutStatus = FunctionReturnType<typeof api.checkouts.lifecycle.statusBySession>;

export type PaymentResultState =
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

export type PaymentResult = {
  state: PaymentResultState;
  timedOut: boolean;
};

export type SettledPaymentResult = Exclude<
  PaymentResultState,
  { kind: "loading" | "missing-reference" }
>;

export function initialPaymentResultState(hasReference: boolean): PaymentResult {
  const loading: PaymentResult = { state: { kind: "loading" }, timedOut: false };

  return hasReference ? loading : reducePaymentResult(loading, { type: "reference-missing" });
}

export function reducePaymentResult(
  result: PaymentResult,
  event: PaymentResultEvent,
): PaymentResult {
  switch (event.type) {
    case "reference-missing":
      return { state: { kind: "missing-reference" }, timedOut: false };
    case "timed-out":
      return timeout(result);
    case "status-received":
      return receiveStatus(result, event.status);
  }
}

export function isCompletedPaymentResult(state: PaymentResultState): boolean {
  return state.kind === "completed-with-token" || state.kind === "completed-emailed";
}

function timeout(result: PaymentResult): PaymentResult {
  if (result.state.kind === "pending") {
    return { state: { kind: "failed" }, timedOut: true };
  }

  return { ...result, timedOut: true };
}

function receiveStatus(result: PaymentResult, status: CheckoutStatus): PaymentResult {
  if (
    result.state.kind === "missing-reference" ||
    result.state.kind === "completed-with-token" ||
    result.state.kind === "completed-emailed" ||
    result.state.kind === "refunded"
  ) {
    return result;
  }

  return { state: stateForCheckoutStatus(status, result.timedOut), timedOut: result.timedOut };
}

function stateForCheckoutStatus(status: CheckoutStatus, timedOut: boolean): PaymentResultState {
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
