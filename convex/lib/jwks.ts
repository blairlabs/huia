import { SECOND, RateLimiter, type RateLimitReturns } from "@convex-dev/rate-limiter";
import { components } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";

export const JWKS_PATH = "/api/auth/convex/jwks";

export const JWKS_CACHE_CONTROL = "public, max-age=300";

export const JWKS_RATE_LIMITED_MESSAGE =
  "Too many requests for the signing keys. Try again in a moment.";

const jwksRequests = new RateLimiter(components.rateLimiter, {
  deploymentJwks: { kind: "token bucket", rate: 30, period: SECOND, capacity: 90, shards: 10 },
});

export async function limitJwksRequest(ctx: ActionCtx): Promise<RateLimitReturns> {
  try {
    return await jwksRequests.limit(ctx, "deploymentJwks");
  } catch (error) {
    console.error(
      "The shared JWKS rate limit could not be applied, so the key set was served",
      error,
    );

    return { ok: true };
  }
}
