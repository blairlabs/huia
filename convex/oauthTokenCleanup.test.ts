/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import crons from "@/convex/crons";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import { insertOrganization } from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { MCP_TEST_ENV } from "@/convex/test/mcpOAuth.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const DAY_MS = 24 * 60 * 60 * 1000;

const MINUTE_MS = 60 * 1000;

const tokenListPage = z.object({
  page: z.array(z.object({ token: z.string().nullish() })),
  isDone: z.boolean(),
  continueCursor: z.string(),
});

function setUp(): TestConvexApp {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t, authModules);

  return t;
}

beforeEach(() => {
  for (const [name, value] of Object.entries(MCP_TEST_ENV)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function hashStoredToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));

  return Buffer.from(digest).toString("base64url");
}

async function postRevoke(t: TestConvexApp, clientId: string, token: string): Promise<Response> {
  return await t.fetch("/api/auth/oauth2/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      token,
      token_type_hint: "refresh_token",
    }).toString(),
  });
}

async function listTokens(
  t: TestConvexApp,
  model: "oauthRefreshToken" | "oauthAccessToken",
): Promise<string[]> {
  return await t.run(async (ctx) => {
    const tokens: string[] = [];
    let cursor: string | null = null;

    while (true) {
      const raw: unknown = await ctx.runQuery(components.betterAuth.adapter.findMany, {
        model,
        where: [],
        paginationOpts: { numItems: 200, cursor },
      });

      const page = tokenListPage.parse(raw);

      for (const row of page.page) {
        if (row.token) tokens.push(row.token);
      }

      if (page.isDone) return tokens;

      cursor = page.continueCursor;
    }
  });
}

test("expired OAuth token cron sweeps expired rows in bounded batches while retaining unexpired, replay-evidence, and null/missing-expiry rows", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    expect(crons.crons["delete expired OAuth tokens"]).toBeDefined();

    const t = setUp();
    const now = 1_800_000_000_000;

    await t.run(async (ctx) => {
      await Promise.all([
        ...Array.from({ length: 210 }, (_, index) => {
          const base = {
            token: `expired-refresh-${index}`,
            clientId: "client-active",
            userId: "user-1",
            scopes: ["read", "offline_access"],
            createdAt: now - 31 * DAY_MS,
            expiresAt: index === 0 ? 0 : now - DAY_MS + index,
          };

          const data =
            index % 2 === 0
              ? { ...base, revoked: now - 30 * DAY_MS, rotatedAt: now - 30 * DAY_MS }
              : base;

          return ctx.runMutation(components.betterAuth.adapter.create, {
            input: { model: "oauthRefreshToken", data },
          });
        }),
        ...Array.from({ length: 210 }, (_, index) =>
          ctx.runMutation(components.betterAuth.adapter.create, {
            input: {
              model: "oauthAccessToken",
              data: {
                token: `expired-access-${index}`,
                clientId: "client-active",
                userId: "user-1",
                scopes: ["read"],
                createdAt: now - 2 * MINUTE_MS,
                expiresAt: index === 0 ? 0 : now - MINUTE_MS + index,
              },
            },
          }),
        ),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-at-boundary",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - 30 * DAY_MS,
              expiresAt: now,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-live",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - MINUTE_MS,
              expiresAt: now + 30 * DAY_MS,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-retry-window",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - 2 * MINUTE_MS,
              expiresAt: now + 29 * DAY_MS,
              revoked: now - 10_000,
              rotatedAt: now - 10_000,
              rotationReplayExpiresAt: now + 20_000,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-unexpired-rotated-evidence",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - 2 * DAY_MS,
              expiresAt: now + 28 * DAY_MS,
              revoked: now - DAY_MS,
              rotatedAt: now - DAY_MS,
              rotationReplayExpiresAt: now - DAY_MS + 30_000,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-missing-expiry",
              clientId: "client-no-expiry",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - 40 * DAY_MS,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthRefreshToken",
            data: {
              token: "refresh-null-expiry",
              clientId: "client-no-expiry",
              userId: "user-1",
              scopes: ["read", "offline_access"],
              createdAt: now - 40 * DAY_MS,
              expiresAt: null,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthAccessToken",
            data: {
              token: "access-at-boundary",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read"],
              createdAt: now - 15 * MINUTE_MS,
              expiresAt: now,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthAccessToken",
            data: {
              token: "access-live",
              clientId: "client-active",
              userId: "user-1",
              scopes: ["read"],
              createdAt: now - MINUTE_MS,
              expiresAt: now + 15 * MINUTE_MS,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthAccessToken",
            data: {
              token: "access-missing-expiry",
              clientId: "client-no-expiry",
              userId: "user-1",
              scopes: ["read"],
              createdAt: now - DAY_MS,
            },
          },
        }),
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "oauthAccessToken",
            data: {
              token: "access-null-expiry",
              clientId: "client-no-expiry",
              userId: "user-1",
              scopes: ["read"],
              createdAt: now - DAY_MS,
              expiresAt: null,
            },
          },
        }),
      ]);
    });

    const logs = captureLogLines();

    await t.mutation(internal.crons.cleanupExpiredOAuthTokens, { now });
    expect(logs()).toEqual([
      {
        level: "info",
        message: "Deleted expired OAuth tokens",
        refreshTokensDeleted: 200,
        accessTokensDeleted: 200,
      },
    ]);

    expect(
      (await listTokens(t, "oauthRefreshToken")).filter((token) =>
        token.startsWith("expired-refresh-"),
      ),
    ).toHaveLength(10);

    expect(
      (await listTokens(t, "oauthAccessToken")).filter((token) =>
        token.startsWith("expired-access-"),
      ),
    ).toHaveLength(10);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect((await listTokens(t, "oauthRefreshToken")).toSorted()).toEqual([
      "refresh-at-boundary",
      "refresh-live",
      "refresh-missing-expiry",
      "refresh-null-expiry",
      "refresh-retry-window",
      "refresh-unexpired-rotated-evidence",
    ]);

    expect((await listTokens(t, "oauthAccessToken")).toSorted()).toEqual([
      "access-at-boundary",
      "access-live",
      "access-missing-expiry",
      "access-null-expiry",
    ]);
  } finally {
    vi.useRealTimers();
  }
});

test("OAuth revoke treats expired refresh tokens as no-ops while preserving client validation, null/missing expiry, and unexpired revoked behavior", async () => {
  const t = setUp();
  const now = Date.now();
  const clientId = "client-revoke-contract";

  const rawExpiredRotated = "synthetic-expired-rotated-token";
  const rawExpiredEpoch = "synthetic-expired-epoch-token";
  const rawExpiredUnrevoked = "synthetic-expired-unrevoked-token";
  const rawNullExpiryRevoked = "synthetic-null-expiry-revoked-token";
  const rawMissingExpiryRevoked = "synthetic-missing-expiry-revoked-token";
  const rawUnexpiredRevoked = "synthetic-unexpired-revoked-token";

  const [
    hashedExpiredRotated,
    hashedExpiredEpoch,
    hashedExpiredUnrevoked,
    hashedNullExpiryRevoked,
    hashedMissingExpiryRevoked,
    hashedUnexpiredRevoked,
  ] = await Promise.all([
    hashStoredToken(rawExpiredRotated),
    hashStoredToken(rawExpiredEpoch),
    hashStoredToken(rawExpiredUnrevoked),
    hashStoredToken(rawNullExpiryRevoked),
    hashStoredToken(rawMissingExpiryRevoked),
    hashStoredToken(rawUnexpiredRevoked),
  ]);

  await t.run(async (ctx) => {
    await insertOrganization(ctx);

    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "oauthClient",
        data: {
          clientId,
          name: "Contract Client",
          redirectUris: ["http://127.0.0.1:43123/callback"],
          tokenEndpointAuthMethod: "none",
          grantTypes: ["authorization_code", "refresh_token"],
          createdAt: now - DAY_MS,
          updatedAt: now - DAY_MS,
        },
      },
    });

    await Promise.all([
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: "live-family-expired",
            clientId,
            userId: "user-expired",
            scopes: ["read", "offline_access"],
            createdAt: now - MINUTE_MS,
            expiresAt: now + 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedExpiredRotated,
            clientId,
            userId: "user-expired",
            scopes: ["read", "offline_access"],
            createdAt: now - 31 * DAY_MS,
            expiresAt: now - DAY_MS,
            revoked: now - 30 * DAY_MS,
            rotatedAt: now - 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedExpiredEpoch,
            clientId,
            userId: "user-expired",
            scopes: ["read", "offline_access"],
            createdAt: 0,
            expiresAt: 0,
            revoked: now - 30 * DAY_MS,
            rotatedAt: now - 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedExpiredUnrevoked,
            clientId,
            userId: "user-expired",
            scopes: ["read", "offline_access"],
            createdAt: now - 31 * DAY_MS,
            expiresAt: now - DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: "live-family-null-expiry",
            clientId,
            userId: "user-null-expiry",
            scopes: ["read", "offline_access"],
            createdAt: now - MINUTE_MS,
            expiresAt: now + 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedNullExpiryRevoked,
            clientId,
            userId: "user-null-expiry",
            scopes: ["read", "offline_access"],
            createdAt: now - DAY_MS,
            expiresAt: null,
            revoked: now - MINUTE_MS,
            rotatedAt: now - MINUTE_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: "live-family-missing-expiry",
            clientId,
            userId: "user-missing-expiry",
            scopes: ["read", "offline_access"],
            createdAt: now - MINUTE_MS,
            expiresAt: now + 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedMissingExpiryRevoked,
            clientId,
            userId: "user-missing-expiry",
            scopes: ["read", "offline_access"],
            createdAt: now - DAY_MS,
            revoked: now - MINUTE_MS,
            rotatedAt: now - MINUTE_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: "live-family-unexpired",
            clientId,
            userId: "user-unexpired",
            scopes: ["read", "offline_access"],
            createdAt: now - MINUTE_MS,
            expiresAt: now + 30 * DAY_MS,
          },
        },
      }),
      ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "oauthRefreshToken",
          data: {
            token: hashedUnexpiredRevoked,
            clientId,
            userId: "user-unexpired",
            scopes: ["read", "offline_access"],
            createdAt: now - DAY_MS,
            expiresAt: now + 29 * DAY_MS,
            revoked: now - MINUTE_MS,
            rotatedAt: now - MINUTE_MS,
          },
        },
      }),
    ]);
  });

  const unknownClient = await postRevoke(t, "unknown-client", rawExpiredRotated);

  expect(unknownClient.status).toBe(400);
  expect(await unknownClient.json()).toMatchObject({ error: "invalid_client" });

  const expiredRotatedRes = await postRevoke(t, clientId, rawExpiredRotated);

  expect(expiredRotatedRes.status).toBe(400);
  expect(await expiredRotatedRes.json()).toMatchObject({
    error: "invalid_request",
    error_description: "token not found",
  });

  const expiredEpochRes = await postRevoke(t, clientId, rawExpiredEpoch);

  expect(expiredEpochRes.status).toBe(400);
  expect(await expiredEpochRes.json()).toMatchObject({
    error: "invalid_request",
    error_description: "token not found",
  });

  const expiredUnrevokedRes = await postRevoke(t, clientId, rawExpiredUnrevoked);

  expect(expiredUnrevokedRes.status).toBe(400);
  expect(await expiredUnrevokedRes.json()).toMatchObject({
    error: "invalid_request",
    error_description: "token not found",
  });

  const afterExpiredRevokes = await listTokens(t, "oauthRefreshToken");

  expect(afterExpiredRevokes).toContain("live-family-expired");
  expect(afterExpiredRevokes).toContain(hashedExpiredRotated);
  expect(afterExpiredRevokes).toContain(hashedExpiredEpoch);
  expect(afterExpiredRevokes).toContain(hashedExpiredUnrevoked);

  const expiredUnrevokedRow = await t.run(async (ctx) =>
    z.object({ revoked: z.number().nullish() }).parse(
      await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: "oauthRefreshToken",
        where: [{ field: "token", value: hashedExpiredUnrevoked }],
      }),
    ),
  );

  expect(expiredUnrevokedRow.revoked ?? null).toBeNull();

  expect((await postRevoke(t, clientId, rawNullExpiryRevoked)).status).toBe(400);
  expect((await postRevoke(t, clientId, rawMissingExpiryRevoked)).status).toBe(400);
  expect((await postRevoke(t, clientId, rawUnexpiredRevoked)).status).toBe(400);

  const afterActiveRevokes = await listTokens(t, "oauthRefreshToken");

  expect(afterActiveRevokes).toContain("live-family-expired");
  expect(afterActiveRevokes).not.toContain("live-family-null-expiry");
  expect(afterActiveRevokes).not.toContain("live-family-missing-expiry");
  expect(afterActiveRevokes).not.toContain("live-family-unexpired");
});
