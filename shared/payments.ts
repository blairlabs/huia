import { z } from "zod";

export const PAYMENT_STATES = [
  "pending",
  "completed",
  "expired",
  "refunding",
  "refunded",
  "refund-failed",
] as const;

export type PaymentState = (typeof PAYMENT_STATES)[number];

export const paymentStateLabels = {
  pending: "Pending",
  completed: "Completed",
  expired: "Expired",
  refunding: "Refunding",
  refunded: "Refunded",
  "refund-failed": "Refund failed",
} satisfies Record<PaymentState, string>;

export const paymentFilterSchema = z.enum([...PAYMENT_STATES, "disputed"]);

export type PaymentFilter = z.infer<typeof paymentFilterSchema>;

export const paymentFilterLabels = {
  ...paymentStateLabels,
  disputed: "Disputed",
} satisfies Record<PaymentFilter, string>;

export type RefundOutcome = "pending" | "succeeded" | "failed";

export type CheckoutPaymentFacts =
  | { status: "pending" | "completed" | "expired" }
  | { status: "refunded"; refund: RefundOutcome };

export const refundOutcomeStates = {
  pending: "refunding",
  succeeded: "refunded",
  failed: "refund-failed",
} as const satisfies Record<RefundOutcome, PaymentState>;

export function paymentState(facts: CheckoutPaymentFacts): PaymentState {
  return facts.status === "refunded" ? refundOutcomeStates[facts.refund] : facts.status;
}
