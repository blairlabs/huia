import { describe, expect, it } from "vite-plus/test";
import {
  createMcpTokenBucketRateLimiter,
  MCP_RATE_LIMIT_CAPACITY,
  MCP_RATE_LIMIT_WINDOW_MS,
} from "@/features/mcp/mcp-rate-limit";

describe("createMcpTokenBucketRateLimiter", () => {
  it("allows up to the full capacity and rejects the next request with Retry-After", () => {
    let clock = 1_000_000;

    const limiter = createMcpTokenBucketRateLimiter({
      capacity: 3,
      windowMs: 30_000,
      now: () => clock,
    });

    expect(limiter.take("user-a")).toEqual({ allowed: true, remaining: 2 });
    expect(limiter.take("user-a")).toEqual({ allowed: true, remaining: 1 });
    expect(limiter.take("user-a")).toEqual({ allowed: true, remaining: 0 });
    expect(limiter.take("user-a")).toEqual({ allowed: false, retryAfterSeconds: 10 });

    clock += 10_000;
    expect(limiter.take("user-a")).toEqual({ allowed: true, remaining: 0 });
  });

  it("isolates buckets per person and uses 1,000 requests per hour by default", () => {
    const clock = 5_000;
    const limiter = createMcpTokenBucketRateLimiter({ now: () => clock });

    expect(MCP_RATE_LIMIT_CAPACITY).toBe(1_000);
    expect(MCP_RATE_LIMIT_WINDOW_MS).toBe(3_600_000);
    expect(limiter.take("person-1")).toEqual({ allowed: true, remaining: 999 });
    expect(limiter.take("person-2")).toEqual({ allowed: true, remaining: 999 });
  });

  it("evicts full or oldest buckets once maxEntries is reached", () => {
    let clock = 0;

    const limiter = createMcpTokenBucketRateLimiter({
      capacity: 1,
      windowMs: 1_000,
      maxEntries: 2,
      now: () => clock,
    });

    expect(limiter.take("a")).toEqual({ allowed: true, remaining: 0 });
    expect(limiter.take("b")).toEqual({ allowed: true, remaining: 0 });

    clock = 500;
    expect(limiter.take("c")).toEqual({ allowed: true, remaining: 0 });
    expect(limiter.take("a")).toEqual({ allowed: true, remaining: 0 });
  });
});
