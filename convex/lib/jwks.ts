import { SECOND, RateLimiter } from "@convex-dev/rate-limiter";
import type { RateLimitReturns } from "@convex-dev/rate-limiter";
import { components } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";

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

/** Applies the deployment-wide JWKS token-bucket rate limit, failing open if the rate-limiter component errors. */
export async function limitJwksRequest(ctx: ActionCtx): Promise<RateLimitReturns> {
  try {
    return await jwksRequests.limit(ctx, "deploymentJwks");
  } catch (cause) {
    console.error(
      "The shared JWKS rate limit could not be applied, so the key set was served",
      cause,
    );

    return { ok: true };
  }
}
