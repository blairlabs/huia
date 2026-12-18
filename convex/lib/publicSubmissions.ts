import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

const publicSubmissions = new RateLimiter(components.rateLimiter, {
  eventSubmissions: { kind: "token bucket", rate: 20, period: MINUTE, capacity: 40 },
});

/** Enforce the per-Event public submission token-bucket rate limit, failing with `ConvexError` when exhausted. */
export async function limitPublicSubmission(ctx: MutationCtx, eventId: Id<"events">) {
  const result = await publicSubmissions.limit(ctx, "eventSubmissions", { key: eventId });

  if (!result.ok) {
    throw new ConvexError("Too many submissions for this event. Please try again in a minute.");
  }
}
