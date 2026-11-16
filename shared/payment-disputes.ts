import { z } from "zod";

export const disputeStatusSchema = z.enum([
  "needs_response",
  "under_review",
  "appeal_needs_response",
  "appeal_under_review",
  "won",
  "lost",
]);

export type DisputeStatus = z.infer<typeof disputeStatusSchema>;

export const disputeStatusLabels = {
  needs_response: "Response needed",
  under_review: "Under review",
  appeal_needs_response: "Appeal response needed",
  appeal_under_review: "Appeal under review",
  won: "Organiser won",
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

export function advancesDisputeStatus(
  current: z.infer<typeof disputeStatusSchema>,
  next: z.infer<typeof disputeStatusSchema>,
): boolean {
  if (current === next || current === "won") return false;

  return next === "lost" || disputeStatusOrder[next] > disputeStatusOrder[current];
}
