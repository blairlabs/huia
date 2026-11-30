import type { Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";

export async function completedCheckoutForRegistration(
  ctx: QueryCtx,
  registrationId: Id<"registrations">,
) {
  const [checkout] = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_completed_registration", (q) => q.eq("detail.registrationId", registrationId))
    .take(1);

  return checkout ?? null;
}
