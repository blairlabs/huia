import { Badge } from "@/components/ui/badge";
import { disputeStatusLabels } from "@/shared/payment-disputes";
import type { DisputeStatus } from "@/shared/payment-disputes";
import { paymentStateLabels } from "@/shared/payments";
import type { PaymentState } from "@/shared/payments";

const paymentStateVariants = {
  pending: "info",
  completed: "success",
  expired: "outline",
  refunding: "warning",
  refunded: "secondary",
  "refund-failed": "error",
} as const satisfies Record<PaymentState, string>;

const disputeStatusVariants = {
  needs_response: "error",
  under_review: "warning",
  appeal_needs_response: "error",
  appeal_under_review: "warning",
  won: "success",
  lost: "error",
} as const satisfies Record<DisputeStatus, string>;

/** Renders a coloured badge with the display label for a Checkout payment state. */
export function PaymentStatusBadge({ state }: { state: PaymentState }) {
  return <Badge variant={paymentStateVariants[state]}>{paymentStateLabels[state]}</Badge>;
}

/** Renders a coloured badge showing the Payment dispute status prefixed with `Dispute:`. */
export function PaymentDisputeBadge({ status }: { status: DisputeStatus }) {
  return (
    <Badge variant={disputeStatusVariants[status]}>Dispute: {disputeStatusLabels[status]}</Badge>
  );
}
