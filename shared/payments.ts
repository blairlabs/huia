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

export const paymentFilterSchema = z.enum([
  "pending",
  "completed",
  "expired",
  "refunded",
  "refund-failed",
  "disputed",
]);

export type PaymentFilter = z.infer<typeof paymentFilterSchema>;

export const paymentFilterLabels = {
  pending: "Pending",
  completed: "Completed",
  expired: "Expired",
  refunded: "Refunded",
  "refund-failed": "Refund failed",
  disputed: "Disputed",
} satisfies Record<PaymentFilter, string>;

export type CheckoutPaymentFacts = {
  status: "pending" | "completed" | "expired" | "refunded";
  refundedAt: number | undefined;
  refundFailedAt: number | undefined;
};

export function paymentState(facts: CheckoutPaymentFacts): PaymentState {
  if (facts.status !== "refunded") return facts.status;

  if (facts.refundFailedAt !== undefined) return "refund-failed";

  return facts.refundedAt === undefined ? "refunding" : "refunded";
}
