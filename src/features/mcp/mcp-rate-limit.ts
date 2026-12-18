/** Default maximum number of request tokens a subject's bucket can hold. */
export const MCP_RATE_LIMIT_CAPACITY = 1_000;

/** Default duration in milliseconds for one full MCP rate-limit token refill. */
export const MCP_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1_000;

const DEFAULT_MAX_BUCKETS = 10_000;

/** Outcome of taking one MCP request token: remaining tokens when allowed, or the minimum whole seconds to wait when denied. */
export type McpRateLimitDecision =
  | { readonly allowed: true; readonly remaining: number }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

/** Per-subject MCP rate limiter that takes one token and reports the decision without throwing. */
export type McpRateLimiter = {
  take(subject: string): McpRateLimitDecision;
};

type TokenBucketState = {
  tokens: number;
  updatedAt: number;
};

type TokenBucketOptions = {
  readonly capacity?: number;
  readonly windowMs?: number;
  readonly maxEntries?: number;
  readonly now?: () => number;
};

function refillTokens(
  bucket: TokenBucketState,
  now: number,
  capacity: number,
  windowMs: number,
): number {
  const elapsed = Math.max(0, now - bucket.updatedAt);

  return Math.min(capacity, bucket.tokens + (elapsed * capacity) / windowMs);
}

/** Creates a per-subject token bucket that refills continuously over the window and evicts full or oldest buckets at the subject limit, defaulting to the exported capacity and window, the built-in subject limit, and `Date.now`. */
export function createMcpTokenBucketRateLimiter(options: TokenBucketOptions = {}): McpRateLimiter {
  const capacity = options.capacity ?? MCP_RATE_LIMIT_CAPACITY;
  const windowMs = options.windowMs ?? MCP_RATE_LIMIT_WINDOW_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_BUCKETS;
  const now = options.now ?? Date.now;
  const buckets = new Map<string, TokenBucketState>();

  function evictIfNeeded(currentTime: number): void {
    if (buckets.size < maxEntries) return;

    for (const [key, bucket] of buckets) {
      if (refillTokens(bucket, currentTime, capacity, windowMs) >= capacity) {
        buckets.delete(key);
      }
    }

    if (buckets.size < maxEntries) return;

    const oldest = buckets.keys().next().value;

    if (oldest !== undefined) buckets.delete(oldest);
  }

  return {
    take(subject: string): McpRateLimitDecision {
      const currentTime = now();
      const existing = buckets.get(subject);

      const available = existing
        ? refillTokens(existing, currentTime, capacity, windowMs)
        : capacity;

      if (available < 1) {
        if (existing) {
          existing.tokens = available;
          existing.updatedAt = currentTime;
        }

        const neededMs = ((1 - available) * windowMs) / capacity;

        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(neededMs / 1_000)),
        };
      }

      if (existing) buckets.delete(subject);
      else evictIfNeeded(currentTime);

      const remaining = available - 1;
      buckets.set(subject, { tokens: remaining, updatedAt: currentTime });

      return { allowed: true, remaining: Math.floor(remaining) };
    },
  };
}
