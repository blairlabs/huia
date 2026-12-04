/// <reference types="vite/client" />
import { createPublicKey } from "node:crypto";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { createAuthConfig } from "@/convex/auth.config";
import { JWKS_CACHE_CONTROL, JWKS_PATH, JWKS_RATE_LIMITED_MESSAGE } from "@/convex/lib/jwks";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import { clientIpHeaderName } from "@/shared/auth";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const SECRET = "test-secret-test-secret-test-secret-1";

const customJwtProviderSchema = z.object({
  type: z.literal("customJwt"),
  jwks: z.string(),
});

const publicJwksSchema = z.object({
  keys: z
    .array(z.looseObject({ kid: z.string(), kty: z.string(), alg: z.string().optional() }))
    .min(1),
});

beforeEach(() => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("CONVEX_SITE_URL", "http://127.0.0.1:3211");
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
  registerBetterAuth(t, authModules);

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

test("with static JWKS set, the verifier gets an embedded public key set even while the JWKS route is rate-limited", async () => {
  const t = setUp();
  const latest = await t.action(internal.auth.getLatestJwks, {});

  vi.stubEnv("JWKS", JSON.stringify(latest));

  const routeResponse = await t.fetch(JWKS_PATH, { method: "GET" });

  expect(routeResponse.status).toBe(200);

  const routeKeys = publicJwksSchema.parse(await routeResponse.json());

  const responses = await Promise.all(
    Array.from({ length: 400 }, async () => await t.fetch(JWKS_PATH, { method: "GET" })),
  );

  expect(responses.some((response) => response.status === 429)).toBe(true);

  const provider = customJwtProviderSchema.parse(createAuthConfig().providers[0]);

  expect(provider.jwks.startsWith("data:text/plain;charset=utf-8;base64,")).toBe(true);

  const encoded = provider.jwks.slice("data:text/plain;charset=utf-8;base64,".length);

  const embeddedKeys = publicJwksSchema.parse(
    JSON.parse(Buffer.from(encoded, "base64").toString("utf8")),
  );

  expect(embeddedKeys.keys[0]?.kid).toBe(routeKeys.keys[0]?.kid);
  expect(createPublicKey({ key: embeddedKeys.keys[0] ?? {}, format: "jwk" }).type).toBe("public");

  const rotated = await t.action(internal.auth.rotateKeys, {});

  expect(rotated[0]?.id).toBeDefined();
  expect(rotated[0]?.id).not.toBe(latest[0]?.id);
});

test("every /64 inside one IPv6 /48 shares one sign-in rate-limit bucket", async () => {
  const t = setUp();
  const ipHeader = clientIpHeaderName(SECRET);

  async function attemptSignIn(ip: string) {
    return await t.fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        [ipHeader]: ip,
      },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password-123" }),
    });
  }

  for (const ip of ["2001:db8:42:1::1", "2001:db8:42:2::1", "2001:db8:42:3::1"]) {
    const response = await attemptSignIn(ip);

    expect(response.status).toBe(401);
  }

  const samePrefix = await attemptSignIn("2001:db8:42:ff00::9");

  expect(samePrefix.status).toBe(429);

  const otherPrefix = await attemptSignIn("2001:db8:43:1::1");

  expect(otherPrefix.status).toBe(401);
});
