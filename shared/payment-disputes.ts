import { z } from "zod";

/** Accepts Stripe Payment dispute statuses that Huia tracks, excluding preliminary inquiries and fraud warnings. */
export const disputeStatusSchema = z.enum([
  "needs_response",
  "under_review",
  "appeal_needs_response",
  "appeal_under_review",
  "won",
  "lost",
]);

/** Stored Payment dispute status, with appeal stages distinct from the initial review. */
export type DisputeStatus = z.infer<typeof disputeStatusSchema>;

/** Labels for Payments that identify whose side won when a dispute closes. */
export const disputeStatusLabels = {
  needs_response: "Response needed",
  under_review: "Under review",
  appeal_needs_response: "Appeal response needed",
  appeal_under_review: "Appeal under review",
  won: "Organisation won",
  lost: "Buyer won",
} satisfies Record<z.infer<typeof disputeStatusSchema>, string>;

const disputeStatusOrder = {
  needs_response: 1,
  under_review: 2,
  lost: 3,
  appeal_needs_response: 4,
  appeal_under_review: 5,
  won: 6,
};

/** Ignores duplicate and backward dispute updates, but accepts a loss after an appeal and treats a win as final. */
export function advancesDisputeStatus(
  current: z.infer<typeof disputeStatusSchema>,
  next: z.infer<typeof disputeStatusSchema>,
): boolean {
  if (current === next || current === "won") return false;

  return next === "lost" || disputeStatusOrder[next] > disputeStatusOrder[current];
}
