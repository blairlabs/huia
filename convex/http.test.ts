/// <reference types="vite/client" />
import { register as registerBetterAuth } from "@convex-dev/better-auth/test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { JWKS_CACHE_CONTROL, JWKS_PATH, JWKS_RATE_LIMITED_MESSAGE } from "@/convex/lib/jwks";
import schema from "@/convex/schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const SECRET = "test-secret-test-secret-test-secret-1";

beforeEach(() => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("AUTH_PROXY_SECRET", SECRET);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function setUp() {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t, "betterAuth");

  return t;
}

test("the JWKS key set is routed on its own so Better Auth never rate limits it", async () => {
  const router = (await import("@/convex/http")).default;

  expect(router.lookup("/api/auth/convex/jwks", "GET")?.[2]).toBe("/api/auth/convex/jwks");
  expect(router.lookup("/api/auth/sign-in/email", "GET")?.[2]).toBe("/api/auth/*");
});

test("the key set is served with a public cache lifetime", async () => {
  const t = setUp();
  const first = await t.fetch(JWKS_PATH, { method: "GET" });
  const firstBody = await first.text();

  expect(first.status).toBe(200);
  expect(first.headers.get("cache-control")).toBe(JWKS_CACHE_CONTROL);
  expect(JSON.parse(firstBody).keys.length).toBeGreaterThan(0);

  const second = await t.fetch(JWKS_PATH, { method: "GET" });

  expect(second.status).toBe(200);
  expect(await second.text()).toBe(firstBody);
});

test("a fetch a second serves keys as usual", async () => {
  const t = setUp();

  for (let request = 0; request < 30; request += 1) {
    vi.advanceTimersByTime(1000);

    const response = await t.fetch(JWKS_PATH, { method: "GET" });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(JWKS_CACHE_CONTROL);
  }
});

test("a burst past the ceiling is refused with a retry-after instead of empty keys", async () => {
  const t = setUp();

  const responses = await Promise.all(
    Array.from({ length: 400 }, async () => await t.fetch(JWKS_PATH, { method: "GET" })),
  );

  const statuses = responses.map((response) => response.status);
  const refused = responses.find((response) => response.status === 429);

  expect(statuses.every((status) => status === 200 || status === 429)).toBe(true);
  expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  expect(refused).toBeDefined();
  expect(refused?.headers.get("cache-control")).toBe("no-store");
  expect(Number(refused?.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(await refused?.json()).toEqual({ message: JWKS_RATE_LIMITED_MESSAGE });
});
