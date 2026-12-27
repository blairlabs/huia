import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

const publicSubmissions = new RateLimiter(components.rateLimiter, {
  eventSubmissions: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 500 },
});

/** Failure returned when an Event's public submission rate limit is exhausted. */
export class PublicSubmissionRateLimitedError extends Data.TaggedError(
  "PublicSubmissionRateLimitedError",
)<{
  readonly operation: "limitPublicSubmission";
  readonly reason: "EventSubmissionsExhausted";
  readonly eventId: Id<"events">;
  readonly retryAfterMs: number;
  readonly message: string;
}> {}

/**
 * Consume one token from the per-Event public submission rate limit.
 *
 * @returns `PublicSubmissionRateLimitedError` when the Event's token bucket is empty; no token is consumed.
 */
export async function limitPublicSubmission(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Result.Result<void, PublicSubmissionRateLimitedError>> {
  const result = await publicSubmissions.limit(ctx, "eventSubmissions", { key: eventId });

  if (result.ok) return Result.void;

  return Result.fail(
    new PublicSubmissionRateLimitedError({
      operation: "limitPublicSubmission",
      reason: "EventSubmissionsExhausted",
      eventId,
      retryAfterMs: result.retryAfter,
      message: `The public submission was refused because the Event submission rate limit is exhausted (retry after ${result.retryAfter} ms).`,
    }),
  );
}
