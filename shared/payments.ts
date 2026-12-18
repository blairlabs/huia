import { z } from "zod";

/** Checkout payment states for Payments, with disputes tracked separately. */
export const PAYMENT_STATES = [
  "pending",
  "completed",
  "expired",
  "refunding",
  "refunded",
  "refund-failed",
] as const;

/** Derived Checkout state that distinguishes pending, successful and failed refunds. */
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** Display labels for the underlying payment state, even when a dispute is shown alongside it. */
export const paymentStateLabels = {
  pending: "Pending",
  completed: "Completed",
  expired: "Expired",
  refunding: "Refunding",
  refunded: "Refunded",
  "refund-failed": "Refund failed",
} satisfies Record<PaymentState, string>;

/** Validates Payments filter values, including disputes as a separate criterion. */
export const paymentFilterSchema = z.enum([...PAYMENT_STATES, "disputed"]);

/** Selects either an underlying payment state or Checkouts flagged as disputed. */
export type PaymentFilter = z.infer<typeof paymentFilterSchema>;

/** Labels for the Payments filter menu, including the dispute option. */
export const paymentFilterLabels = {
  ...paymentStateLabels,
  disputed: "Disputed",
} satisfies Record<PaymentFilter, string>;

/** Outcome of a refund attempt, independent of the stored Checkout status. */
export type RefundOutcome = "pending" | "succeeded" | "failed";

/** Inputs for deriving the payment state, requiring a refund outcome only for a Checkout marked refunded. */
export type CheckoutPaymentFacts =
  | { status: "pending" | "completed" | "expired" }
  | { status: "refunded"; refund: RefundOutcome };

/** Maps a refund outcome to the payment state shown in Payments. */
export const refundOutcomeStates = {
  pending: "refunding",
  succeeded: "refunded",
  failed: "refund-failed",
} as const satisfies Record<RefundOutcome, PaymentState>;

/** Keeps the Checkout status unless it is marked refunded, in which case the refund outcome determines the state. */
export function paymentState(facts: CheckoutPaymentFacts): PaymentState {
  return facts.status === "refunded" ? refundOutcomeStates[facts.refund] : facts.status;
}
