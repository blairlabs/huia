import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { CHECKOUT_ATTEMPTS_READ_LIMIT } from "@/shared/limits";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCheckoutAttemptKey(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function checkoutHoldsSeat(checkout: Pick<Doc<"checkoutSessions">, "detail">): boolean {
  return checkout.detail.kind === "pending" && checkout.detail.seatHeld;
}

export async function countOwnSeatHolds(
  ctx: QueryCtx,
  eventId: Id<"events">,
  submissionKey: string | undefined,
): Promise<number> {
  if (submissionKey === undefined || !isCheckoutAttemptKey(submissionKey)) return 0;

  const checkouts = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_submission_key", (q) => q.eq("submissionKey", submissionKey))
    .order("desc")
    .take(CHECKOUT_ATTEMPTS_READ_LIMIT);

  return checkouts.filter((checkout) => checkout.eventId === eventId && checkoutHoldsSeat(checkout))
    .length;
}
