import { SECOND, RateLimiter } from "@convex-dev/rate-limiter";
import type { RateLimitReturns } from "@convex-dev/rate-limiter";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { components } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";
import { writeLog } from "@/convex/lib/log";
import { errorLogFields } from "@/shared/error-log-fields";

/** HTTP endpoint path serving the deployment's JSON Web Key Set for MCP token verification. */
export const JWKS_PATH = "/api/auth/convex/jwks";

/** HTTP `Cache-Control` header value applied to JWKS responses. */
export const JWKS_CACHE_CONTROL = "public, max-age=300";

/** Error message returned as `message` in the JSON body when a JWKS request exceeds the deployment rate limit. */
export const JWKS_RATE_LIMITED_MESSAGE =
  "Too many requests for the signing keys. Try again in a moment.";

const jwksRequests = new RateLimiter(components.rateLimiter, {
  deploymentJwks: { kind: "token bucket", rate: 30, period: SECOND, capacity: 90, shards: 10 },
});

/** The rate-limiter component rejected the call that applies the deployment-wide JWKS limit. */
class JwksRateLimitError extends Data.TaggedError("JwksRateLimitError")<{
  readonly operation: "limitJwksRequest";
  readonly reason: "RateLimiterFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

async function applyJwksRateLimit(
  ctx: ActionCtx,
): Promise<Result.Result<RateLimitReturns, JwksRateLimitError>> {
  return await jwksRequests.limit(ctx, "deploymentJwks").then(Result.succeed, (cause: unknown) =>
    Result.fail(
      new JwksRateLimitError({
        operation: "limitJwksRequest",
        reason: "RateLimiterFailed",
        message: "The shared JWKS rate limit could not be applied, so the key set was served",
        cause,
      }),
    ),
  );
}

/** Applies the deployment-wide JWKS token-bucket rate limit, failing open if the rate-limiter component errors. */
export async function limitJwksRequest(ctx: ActionCtx): Promise<RateLimitReturns> {
  return Result.getOrElse(await applyJwksRateLimit(ctx), (error) => {
    writeLog("warn", error.message, {
      errorTag: error._tag,
      operation: error.operation,
      reason: error.reason,
      ...errorLogFields(error.cause),
    });

    return { ok: true };
  });
}
