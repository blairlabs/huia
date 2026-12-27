/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { components } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { insertOrganization } from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import {
  ADMIN,
  APP_URL,
  fromClientIp,
  MCP_TEST_ENV,
  signInAdmin,
} from "@/convex/test/mcpOAuth.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const VENUE_IP = "203.0.113.5";

const countedPaths = z.object({ page: z.array(z.object({ key: z.string() })) });

beforeEach(() => {
  for (const [name, value] of Object.entries(MCP_TEST_ENV)) vi.stubEnv(name, value);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function setUp(): TestConvexApp {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t, authModules);

  return t;
}

/** Sends a Better Auth request from the venue's address, all at one moment of the fake clock. */
async function send(t: TestConvexApp, method: string, path: string, cookie = "") {
  return await t.fetch(`/api/auth${path}`, {
    method,
    headers: {
      origin: APP_URL,
      "content-type": "application/json",
      cookie,
      ...fromClientIp(VENUE_IP),
    },
    ...(method === "POST" ? { body: "{}" } : null),
  });
}

test("a signed-in person keeps their session however many visitors share their address", async () => {
  const t = setUp();
  await t.run(insertOrganization);
  const cookie = await signInAdmin(t);

  for (let visitor = 0; visitor < 150; visitor += 1) {
    expect((await send(t, "GET", "/get-session")).status).toBe(200);
    expect((await send(t, "GET", "/convex/token")).status).toBe(401);
  }

  const session = await send(t, "GET", "/get-session", cookie);
  const token = await send(t, "GET", "/convex/token?disableRefresh=true", cookie);

  await expect(session.json()).resolves.toMatchObject({ user: { email: ADMIN.email } });
  await expect(token.json()).resolves.toEqual({ token: expect.any(String) });

  const counted = await t.run(async (ctx) =>
    countedPaths.parse(
      await ctx.runQuery(components.betterAuth.adapter.findMany, {
        model: "rateLimit",
        where: [],
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ),
  );

  expect(counted.page.filter(({ key }) => key.startsWith(VENUE_IP))).toEqual([]);
});

const LIMITS: [string, string, string, number][] = [
  ["signing in with a password", "POST", "/sign-in/email", 3],
  ["signing in with the organisation's provider", "POST", "/sign-in/oauth2", 3],
  ["signing up", "POST", "/sign-up/email", 3],
  ["changing a password", "POST", "/change-password", 3],
  ["asking for a password reset", "POST", "/request-password-reset", 3],
  ["resetting a password", "POST", "/reset-password", 100],
  ["signing out", "POST", "/sign-out", 100],
  ["authorising an AI assistant", "GET", "/oauth2/authorize", 30],
  ["exchanging an AI assistant's code", "POST", "/oauth2/token", 20],
  ["registering an AI assistant", "POST", "/oauth2/register", 20],
];

test.each(LIMITS)("%s is still limited per address", async (_name, method, path, allowed) => {
  const t = setUp();
  await t.run(insertOrganization);

  for (let request = 0; request < allowed; request += 1) {
    expect((await send(t, method, path)).status).not.toBe(429);
  }

  expect((await send(t, method, path)).status).toBe(429);
});
