import type { Doc } from "@/convex/_generated/dataModel";

/** Display labels for each Ticket restriction kind. */
export const TICKET_RESTRICTION_LABELS = {
  suspended: "Suspended",
  void: "Void",
} as const satisfies Record<NonNullable<Doc<"tickets">["restriction"]>["kind"], string>;
