/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { createFunctionHandle } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api, components, internal } from "@/convex/_generated/api";
import { api as betterAuthApi } from "@/convex/betterAuth/_generated/api";
import authSchema from "@/convex/betterAuth/schema";
import schema from "@/convex/schema";
import { GRANT_REVOKED_DURING_ISSUE } from "@/convex/lib/oauthGrantIssuance";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import { insertOrganization } from "@/convex/test/huiaFixtures";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import {
  APP_URL,
  CLIENT_METADATA,
  CONVEX_SITE_URL,
  MCP_TEST_ENV,
  answerConsent,
  authorizationCode,
  authorizeQuery,
  callerFor,
  claimsOf,
  codeExchangeBody,
  connectAssistant,
  consentQuery,
  exchangeCode,
  fromClientIp,
  reauthorizationCode,
  refreshTokens,
  registerClient,
  signIn,
  signInAdmin,
  tokenResponse,
} from "@/convex/test/mcpOAuth";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const DAY_MS = 24 * 60 * 60 * 1000;

const redirectReply = z.object({ url: z.string() });

const liveRefreshTokens = z.object({
  page: z.array(z.object({ createdAt: z.number(), expiresAt: z.number() })),
});

beforeEach(() => {
  for (const [name, value] of Object.entries(MCP_TEST_ENV)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function setUp(): TestConvexApp {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t, authModules);

  return t;
}

function sessionCaller(t: TestConvexApp, accessToken: string) {
  return t.withIdentity({ issuer: CONVEX_SITE_URL, subject: claimsOf(accessToken).sub });
}

async function setAllowAiAssistants(t: TestConvexApp, accessToken: string, allowed: boolean) {
  await sessionCaller(t, accessToken).mutation(api.organizations.setAllowAiAssistants, {
    allowed,
  });
}

test("an access token lasts 15 minutes and its refresh token rotates and lasts 30 days", async () => {
  const t = setUp();
  const { clientId, tokens } = await connectAssistant(t);
  const { iat, exp } = claimsOf(tokens.access_token);

  expect(tokens.expires_in).toBe(15 * 60);
  expect(exp - iat).toBe(15 * 60);

  const refreshed = tokenResponse.parse(
    await (await refreshTokens(t, clientId, tokens.refresh_token)).json(),
  );

  expect(refreshed.refresh_token).not.toBe(tokens.refresh_token);

  const live = await t.run(async (ctx) => {
    const rows: unknown = await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "oauthRefreshToken",
      where: [{ field: "revoked", operator: "eq", value: null }],
      paginationOpts: { numItems: 10, cursor: null },
    });

    return liveRefreshTokens.parse(rows);
  });

  expect(live.page.map((row) => row.expiresAt - row.createdAt)).toEqual([30 * DAY_MS]);
});

test("a person sees each connected app on their account and revoking one stops it at once", async () => {
  const t = setUp();
  const { clientId, tokens, caller } = await connectAssistant(t, "read offline_access");
  const person = sessionCaller(t, tokens.access_token);

  await expect(person.query(api.oauthGrants.listMine, {})).resolves.toEqual([
    {
      client: { clientId, name: "Test assistant", uri: null, verifiedHost: null, iconUrl: null },
      scopes: ["read", "offline_access"],
      grantedAt: expect.any(Number),
    },
  ]);

  await person.mutation(api.oauthGrants.revoke, { clientId });

  await expect(person.query(api.oauthGrants.listMine, {})).resolves.toEqual([]);
  await expect(caller.query(api.organizations.get, {})).rejects.toThrow("access was revoked");
  expect((await refreshTokens(t, clientId, tokens.refresh_token)).status).toBe(400);
});

test("a token from a revoked grant stays refused after the person connects the same app again", async () => {
  const t = setUp();
  const { cookie, clientId, caller: revokedManage, tokens } = await connectAssistant(t);

  await sessionCaller(t, tokens.access_token).mutation(api.oauthGrants.revoke, { clientId });

  const code = await authorizationCode(t, cookie, clientId, "read offline_access");
  const reconnected = callerFor(t, (await exchangeCode(t, clientId, code)).access_token);

  await expect(reconnected.query(api.organizations.get, {})).resolves.toMatchObject({});
  await expect(
    revokedManage.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" }),
  ).rejects.toThrow("access was revoked");
});

test("an authorization code from a revoked grant can't be exchanged, even after the app is connected again", async () => {
  const t = setUp();
  const { cookie, clientId, tokens } = await connectAssistant(t);
  const pendingManageCode = await reauthorizationCode(t, cookie, clientId);

  await sessionCaller(t, tokens.access_token).mutation(api.oauthGrants.revoke, { clientId });
  await authorizationCode(t, cookie, clientId, "read offline_access");

  const exchange = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(clientId, pendingManageCode),
  });

  expect(exchange.status).toBe(400);
});

async function revokeConsentMidRequest(t: TestConvexApp, clientId: string) {
  await t.run(async (ctx) => {
    await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model: "oauthConsent", where: [{ field: "clientId", value: clientId }] },
      paginationOpts: { numItems: 10, cursor: null },
    });
  });
}

const oauthError = z.object({ error: z.string() });

test("a code exchange that a revocation interrupts issues no tokens", async () => {
  const t = setUp();
  const { cookie, clientId } = await connectAssistant(t);
  const pendingCode = await reauthorizationCode(t, cookie, clientId);

  await revokeConsentMidRequest(t, clientId);

  const exchange = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(clientId, pendingCode),
  });

  expect(exchange.status).toBe(400);
  expect(oauthError.parse(await exchange.json()).error).toBe("invalid_grant");
});

test("a refresh that a revocation interrupts issues no tokens", async () => {
  const t = setUp();
  const { clientId, tokens } = await connectAssistant(t);

  await revokeConsentMidRequest(t, clientId);

  const refresh = await refreshTokens(t, clientId, tokens.refresh_token);

  expect(refresh.status).toBe(400);
  expect(oauthError.parse(await refresh.json()).error).toBe("invalid_grant");
});

test("an authorization code written after its consent is revoked is never stored", async () => {
  const t = setUp();
  const { clientId, tokens } = await connectAssistant(t);
  const userId = claimsOf(tokens.access_token).sub;

  await revokeConsentMidRequest(t, clientId);

  const code = authorizationCodeVerification(userId, clientId, Date.now());

  await expect(
    t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: { model: "verification", data: code },
        onCreateHandle: await createFunctionHandle(internal.auth.onCreate),
      });
    }),
  ).rejects.toThrow(GRANT_REVOKED_DURING_ISSUE);

  const stored = await t.run(async (ctx) => {
    const row: unknown = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "verification",
      where: [{ field: "identifier", value: code.identifier }],
    });

    return row;
  });

  expect(stored).toBeNull();
});

test("turning off AI assistants also voids authorization codes not yet exchanged", async () => {
  const t = setUp();
  const { cookie, clientId, tokens } = await connectAssistant(t);
  const pendingCode = await reauthorizationCode(t, cookie, clientId);

  await setAllowAiAssistants(t, tokens.access_token, false);
  await setAllowAiAssistants(t, tokens.access_token, true);

  const exchange = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(clientId, pendingCode),
  });

  expect(exchange.status).toBe(400);
});

test("connecting the app again with only read narrows the tokens it already holds", async () => {
  const t = setUp();
  const { cookie, clientId, caller: earlierManage, tokens } = await connectAssistant(t);

  const narrower = authorizeQuery(clientId, "read offline_access");

  narrower.set("prompt", "consent");

  const prompt = await t.fetch(`/api/auth/oauth2/authorize?${narrower}`, {
    headers: { cookie, accept: "application/json" },
  });

  const consentUrl = new URL(redirectReply.parse(await prompt.json()).url, APP_URL);

  await answerConsent(t, cookie, consentUrl.search.slice(1), true);

  const refreshed = tokenResponse.parse(
    await (await refreshTokens(t, clientId, tokens.refresh_token)).json(),
  );

  for (const caller of [earlierManage, callerFor(t, refreshed.access_token)]) {
    await expect(caller.query(api.organizations.get, {})).resolves.toMatchObject({});
    await expect(
      caller.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" }),
    ).rejects.toThrow("only given read access");
  }
});

test("Better Auth's own consent editing stays off, so revoking always goes through Huia's cleanup", async () => {
  const t = setUp();
  const { cookie } = await connectAssistant(t);

  const consentId = await t.run(async (ctx) => {
    const consent: unknown = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "oauthConsent",
      where: [],
    });

    return z.object({ _id: z.string() }).parse(consent)._id;
  });

  for (const path of ["/api/auth/oauth2/update-consent", "/api/auth/oauth2/delete-consent"]) {
    const response = await t.fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_URL, cookie },
      body: JSON.stringify({ id: consentId, update: { scopes: ["read"] } }),
    });

    expect({ path, status: response.status }).toEqual({ path, status: 404 });
  }
});

test("an AI assistant can't list or revoke connected apps", async () => {
  const t = setUp();
  const { clientId, caller } = await connectAssistant(t);

  await expect(caller.query(api.oauthGrants.listMine, {})).rejects.toThrow("Sign in to Huia");
  await expect(caller.mutation(api.oauthGrants.revoke, { clientId })).rejects.toThrow(
    "Sign in to Huia",
  );
});

test("a change made through an AI assistant is logged against the person, via the assistant", async () => {
  const t = setUp();
  const { tokens, caller } = await connectAssistant(t);

  await caller.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" });
  await sessionCaller(t, tokens.access_token).mutation(api.organizations.updateTimeZone, {
    timeZone: "Pacific/Auckland",
  });

  const entries = await t.run(async (ctx) => await ctx.db.query("auditLog").order("asc").take(10));

  expect(entries.map(({ actorName, via }) => ({ actorName, via }))).toEqual([
    { actorName: "Ada", via: { kind: "mcp", clientName: "Test assistant" } },
    { actorName: "Ada", via: undefined },
  ]);
});

test("turning off AI assistants hides the OAuth server and revokes every connected app", async () => {
  const t = setUp();
  const { clientId, tokens, caller } = await connectAssistant(t);

  await setAllowAiAssistants(t, tokens.access_token, false);

  await expect(caller.query(api.organizations.get, {})).rejects.toThrow(
    "doesn't allow AI assistants",
  );

  for (const path of [
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server/api/auth",
    "/api/auth/.well-known/oauth-authorization-server",
    "/api/auth/oauth2/get-consents",
  ]) {
    expect({ path, status: (await t.fetch(path)).status }).toEqual({ path, status: 404 });
  }

  const register = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(CLIENT_METADATA),
  });

  expect(register.status).toBe(404);
  expect((await refreshTokens(t, clientId, tokens.refresh_token)).status).toBe(404);

  await setAllowAiAssistants(t, tokens.access_token, true);

  expect((await t.fetch("/.well-known/oauth-protected-resource/mcp")).status).toBe(200);
  await expect(
    sessionCaller(t, tokens.access_token).query(api.oauthGrants.listMine, {}),
  ).resolves.toEqual([]);
  await expect(caller.query(api.organizations.get, {})).rejects.toThrow("access was revoked");
  expect((await refreshTokens(t, clientId, tokens.refresh_token)).status).toBe(400);
});

test("a person whose Membership was revoked can't allow an AI assistant", async () => {
  const t = setUp();
  const cookie = await signInAdmin(t);
  const clientId = await registerClient(t);
  const oauthQuery = await consentQuery(t, cookie, clientId, "read");

  await t.run(async (ctx) => {
    const membership = await ctx.db.query("memberships").first();

    if (membership) await ctx.db.patch("memberships", membership._id, { status: "inactive" });
  });

  const refused = await answerConsent(t, cookie, oauthQuery, true);

  expect(refused.status).toBe(403);
  expect(await refused.json()).toMatchObject({ error: "access_denied" });

  const denied = await answerConsent(t, cookie, oauthQuery, false);

  expect(new URL(String((await denied.json()).url)).searchParams.get("error")).toBe(
    "access_denied",
  );
});

test("the consent page reads the client's name and whether its identity is verified", async () => {
  const t = setUp();
  const { clientId, tokens } = await connectAssistant(t);

  await expect(
    sessionCaller(t, tokens.access_token).query(api.oauthGrants.consentClient, { clientId }),
  ).resolves.toEqual({
    clientId,
    name: "Test assistant",
    uri: null,
    verifiedHost: null,
    iconUrl: null,
  });

  await expect(
    sessionCaller(t, tokens.access_token).query(api.oauthGrants.consentClient, {
      clientId: "missing",
    }),
  ).resolves.toBeNull();
});

test("only verified CIMD clients with an https logo_uri expose iconUrl", async () => {
  const t = setUp();
  const { tokens } = await connectAssistant(t);
  const person = sessionCaller(t, tokens.access_token);
  const userId = claimsOf(tokens.access_token).sub;

  const dcrResponse = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...CLIENT_METADATA,
      client_name: "Unverified Spoof",
      logo_uri: "https://example.com/spoof.png",
    }),
  });

  expect(dcrResponse.status).toBe(201);

  const dcrClientId = z.object({ client_id: z.string() }).parse(await dcrResponse.json()).client_id;

  const cimdClientId = "https://vscode.dev/oauth/client-metadata.json";
  const cimdLogoUrl = "https://code.visualstudio.com/assets/branding/code-stable.png";
  const httpIconClientId = "https://example.org/oauth/client-metadata.json";

  await t.run(async (ctx) => {
    const now = Date.now();

    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "oauthClient",
        data: {
          clientId: cimdClientId,
          clientDiscoveryId: cimdClientId,
          name: "Visual Studio Code",
          icon: cimdLogoUrl,
          redirectUris: ["http://127.0.0.1:33418/"],
          createdAt: now,
          updatedAt: now,
        },
      },
    });

    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "oauthClient",
        data: {
          clientId: httpIconClientId,
          clientDiscoveryId: httpIconClientId,
          name: "Insecure Icon App",
          icon: "http://example.org/logo.png",
          redirectUris: ["http://127.0.0.1:33419/"],
          createdAt: now,
          updatedAt: now,
        },
      },
    });

    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "oauthConsent",
        data: {
          clientId: cimdClientId,
          userId,
          scopes: ["read", "manage"],
          createdAt: now,
          updatedAt: now,
        },
      },
    });
  });

  await expect(
    person.query(api.oauthGrants.consentClient, { clientId: dcrClientId }),
  ).resolves.toEqual({
    clientId: dcrClientId,
    name: "Unverified Spoof",
    uri: null,
    verifiedHost: null,
    iconUrl: null,
  });

  await expect(
    person.query(api.oauthGrants.consentClient, { clientId: cimdClientId }),
  ).resolves.toEqual({
    clientId: cimdClientId,
    name: "Visual Studio Code",
    uri: null,
    verifiedHost: "vscode.dev",
    iconUrl: cimdLogoUrl,
  });

  await expect(
    person.query(api.oauthGrants.consentClient, { clientId: httpIconClientId }),
  ).resolves.toEqual({
    clientId: httpIconClientId,
    name: "Insecure Icon App",
    uri: null,
    verifiedHost: "example.org",
    iconUrl: null,
  });

  const grants = await person.query(api.oauthGrants.listMine, {});
  const cimdGrant = grants.find((grant) => grant.client.clientId === cimdClientId);

  expect(cimdGrant?.client).toEqual({
    clientId: cimdClientId,
    name: "Visual Studio Code",
    uri: null,
    verifiedHost: "vscode.dev",
    iconUrl: cimdLogoUrl,
  });
});

test("one address can register at most 20 clients an hour", async () => {
  const t = setUp();
  await t.run(insertOrganization);

  const register = (ip: string) =>
    t.fetch("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json", ...fromClientIp(ip) },
      body: JSON.stringify(CLIENT_METADATA),
    });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    expect((await register("203.0.113.7")).status).toBe(201);
  }

  expect((await register("203.0.113.7")).status).toBe(429);
  expect((await register("203.0.113.8")).status).toBe(201);
});

test("environment variables switch off dynamic registration and client metadata documents", async () => {
  const t = setUp();
  await t.run(insertOrganization);

  vi.stubEnv("MCP_DCR", "off");
  vi.stubEnv("MCP_CIMD", "off");

  const metadata = await (await t.fetch("/.well-known/oauth-authorization-server/api/auth")).json();

  expect(metadata).not.toHaveProperty("registration_endpoint");
  expect(metadata).not.toHaveProperty("client_id_metadata_document_supported", true);

  const register = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(CLIENT_METADATA),
  });

  expect(register.status).not.toBe(201);
});

test("revoking a person's Membership revokes all of their connected apps so re-granting Access requires reconnecting", async () => {
  const t = setUp();
  const { caller: adaCaller, tokens: adaTokens } = await connectAssistant(t);
  const adaSession = sessionCaller(t, adaTokens.access_token);

  const bea = { email: "bea@example.com", password: "correct-horse-battery", name: "Bea" };

  await t.action(internal.setup.createAdmin, bea);

  const beaCookie = await signIn(t, bea);
  const firstClientId = await registerClient(t);
  const secondClientId = await registerClient(t);

  const firstTokens = await exchangeCode(
    t,
    firstClientId,
    await authorizationCode(t, beaCookie, firstClientId),
  );

  const secondTokens = await exchangeCode(
    t,
    secondClientId,
    await authorizationCode(t, beaCookie, secondClientId),
  );

  const pendingCode = await reauthorizationCode(t, beaCookie, firstClientId);
  const beaFirstCaller = callerFor(t, firstTokens.access_token);
  const beaSecondCaller = callerFor(t, secondTokens.access_token);
  const beaSession = sessionCaller(t, firstTokens.access_token);

  await expect(beaSession.query(api.oauthGrants.listMine, {})).resolves.toHaveLength(2);
  await expect(beaFirstCaller.query(api.organizations.get, {})).resolves.toMatchObject({});

  const beaMembership = await t.run(async (ctx) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_subject", (q) => q.eq("subject", claimsOf(firstTokens.access_token).sub))
      .unique();

    if (!user) throw new Error("Expected Bea user");

    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();

    if (!membership) throw new Error("Expected Bea membership");

    return { userId: user._id, membershipId: membership._id };
  });

  await adaSession.mutation(api.memberships.revoke, { membershipId: beaMembership.membershipId });
  await adaSession.mutation(api.memberships.grant, { userId: beaMembership.userId, role: "admin" });

  await expect(beaSession.query(api.oauthGrants.listMine, {})).resolves.toEqual([]);
  await expect(beaFirstCaller.query(api.organizations.get, {})).rejects.toThrow(
    "access was revoked",
  );
  await expect(beaSecondCaller.query(api.organizations.get, {})).rejects.toThrow(
    "access was revoked",
  );
  expect((await refreshTokens(t, firstClientId, firstTokens.refresh_token)).status).toBe(400);
  expect((await refreshTokens(t, secondClientId, secondTokens.refresh_token)).status).toBe(400);

  const staleExchange = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(firstClientId, pendingCode),
  });

  expect(staleExchange.status).toBe(400);

  await expect(adaCaller.query(api.organizations.get, {})).resolves.toMatchObject({});

  const reconnectedTokens = await exchangeCode(
    t,
    firstClientId,
    await authorizationCode(t, beaCookie, firstClientId, "read offline_access"),
  );

  await expect(
    callerFor(t, reconnectedTokens.access_token).query(api.organizations.get, {}),
  ).resolves.toMatchObject({});
});

test("revoking a Membership deletes the person's refresh tokens immediately even when verification has multiple pages", async () => {
  const t = setUp();
  const { tokens: adaTokens } = await connectAssistant(t);
  const adaSession = sessionCaller(t, adaTokens.access_token);

  const bea = { email: "bea@example.com", password: "correct-horse-battery", name: "Bea" };

  await t.action(internal.setup.createAdmin, bea);

  const beaCookie = await signIn(t, bea);
  const clientId = await registerClient(t);

  const oldTokens = await exchangeCode(
    t,
    clientId,
    await authorizationCode(t, beaCookie, clientId),
  );

  const beaMembership = await t.run(async (ctx) => {
    const now = Date.now();

    await Promise.all(
      Array.from({ length: 260 }, (_, index) =>
        ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: "verification",
            data: {
              identifier: `noise-${index}`,
              value: `value-${index}`,
              expiresAt: now + 60_000,
              createdAt: now,
              updatedAt: now,
            },
          },
        }),
      ),
    );

    const user = await ctx.db
      .query("users")
      .withIndex("by_subject", (q) => q.eq("subject", claimsOf(oldTokens.access_token).sub))
      .unique();

    if (!user) throw new Error("Expected Bea user");

    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique();

    if (!membership) throw new Error("Expected Bea membership");

    return { userId: user._id, membershipId: membership._id };
  });

  await adaSession.mutation(api.memberships.revoke, { membershipId: beaMembership.membershipId });
  await adaSession.mutation(api.memberships.grant, { userId: beaMembership.userId, role: "admin" });

  await exchangeCode(t, clientId, await authorizationCode(t, beaCookie, clientId));

  expect((await refreshTokens(t, clientId, oldTokens.refresh_token)).status).toBe(400);
});

test("an app connected while a revocation is still sweeping keeps working once the sweep finishes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    const t = setUp();
    const { cookie, clientId, tokens } = await connectAssistant(t);

    await t.run(async (ctx) => {
      const now = Date.now();

      await Promise.all(
        Array.from({ length: 260 }, (_, index) =>
          ctx.runMutation(components.betterAuth.adapter.create, {
            input: {
              model: "verification",
              data: {
                identifier: `noise-${index}`,
                value: `value-${index}`,
                expiresAt: now + 60_000,
                createdAt: now,
                updatedAt: now,
              },
            },
          }),
        ),
      );
    });

    await setAllowAiAssistants(t, tokens.access_token, false);
    await setAllowAiAssistants(t, tokens.access_token, true);

    const code = await authorizationCode(t, cookie, clientId);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const reconnected = await exchangeCode(t, clientId, code);

    await expect(
      callerFor(t, reconnected.access_token).query(api.organizations.get, {}),
    ).resolves.not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("a code issued under the revoked consent stays void even when the person reconnects before the sweep reaches it", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    const t = setUp();
    const { cookie, clientId, tokens } = await connectAssistant(t);
    const staleCode = await reauthorizationCode(t, cookie, clientId);

    const staleRow = await t.run(async (ctx) => {
      const now = Date.now();

      await Promise.all(
        Array.from({ length: 260 }, (_, index) =>
          ctx.runMutation(components.betterAuth.adapter.create, {
            input: {
              model: "verification",
              data: {
                identifier: `noise-${index}`,
                value: `value-${index}`,
                expiresAt: now + 60_000,
                createdAt: now,
                updatedAt: now,
              },
            },
          }),
        ),
      );

      const rows = await ctx.runQuery(components.betterAuth.adapter.findMany, {
        model: "verification",
        where: [{ field: "value", operator: "contains", value: "authorization_code" }],
        paginationOpts: { numItems: 10, cursor: null },
      });

      return z
        .object({
          page: z.array(
            z.object({
              identifier: z.string(),
              value: z.string(),
              expiresAt: z.number(),
              createdAt: z.number(),
              updatedAt: z.number(),
            }),
          ),
        })
        .parse(rows).page[0];
    });

    if (!staleRow) throw new Error("Expected the pending authorization code");

    await setAllowAiAssistants(t, tokens.access_token, false);

    await t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
        input: {
          model: "verification",
          where: [{ field: "identifier", value: staleRow.identifier }],
        },
        paginationOpts: { numItems: 10, cursor: null },
      });
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: { model: "verification", data: staleRow },
      });
    });

    await setAllowAiAssistants(t, tokens.access_token, true);

    const reconnectCode = await authorizationCode(t, cookie, clientId);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const stale = await t.fetch("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: codeExchangeBody(clientId, staleCode),
    });

    expect(stale.status).toBe(400);
    await expect(exchangeCode(t, clientId, reconnectCode)).resolves.toMatchObject({
      access_token: expect.any(String),
    });
  } finally {
    vi.useRealTimers();
  }
});

function authorizationCodeVerification(userId: string, clientId: string, now: number) {
  return {
    identifier: `code-${userId}-${clientId}-${now}`,
    value: JSON.stringify({
      type: "authorization_code",
      userId,
      query: { client_id: clientId },
    }),
    expiresAt: now + 600_000,
    createdAt: now,
    updatedAt: now,
  };
}

test("revokeAllGrants sweeps pending codes after all old consents and deletes every in-scope token, keeping only a reconnection's consent and code", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    const t = convexTest(authSchema, authModules);
    const now = Date.now();

    await t.run(async (ctx) => {
      await Promise.all(
        Array.from({ length: 260 }, (_, index) =>
          ctx.db.insert("oauthConsent", {
            clientId: `client-${index}`,
            userId: `user-${index}`,
            scopes: ["read"],
            createdAt: now,
            updatedAt: now,
          }),
        ),
      );
      await ctx.db.insert("oauthRefreshToken", {
        token: "old-refresh",
        clientId: "client-0",
        userId: "user-0",
        scopes: ["read"],
        createdAt: now,
        expiresAt: now + DAY_MS,
      });
      await ctx.db.insert("oauthAccessToken", {
        token: "old-access",
        clientId: "client-0",
        userId: "user-0",
        scopes: ["read"],
        createdAt: now,
        expiresAt: now + 60_000,
      });
      await ctx.db.insert("verification", {
        identifier: "unrelated-verification",
        value: "email-verification-token",
        expiresAt: now + 600_000,
        createdAt: now,
        updatedAt: now,
      });
    });

    await t.mutation(betterAuthApi.oauthGrants.revokeAllGrants, {});

    const midSweep = await t.run(async (ctx) => {
      const remainingConsents = await ctx.db.query("oauthConsent").take(300);
      const remainingRefresh = await ctx.db.query("oauthRefreshToken").take(10);
      const remainingAccess = await ctx.db.query("oauthAccessToken").take(10);
      const pendingConsent = remainingConsents[0];

      if (!pendingConsent || !pendingConsent.userId) {
        throw new Error("Expected pending consents after first revocation batch");
      }

      const staleCodeId = await ctx.db.insert(
        "verification",
        authorizationCodeVerification(pendingConsent.userId, pendingConsent.clientId, now + 1),
      );

      const staleRefreshId = await ctx.db.insert("oauthRefreshToken", {
        token: "stale-mid-sweep-refresh",
        clientId: pendingConsent.clientId,
        userId: pendingConsent.userId,
        scopes: ["read"],
        createdAt: now + 1,
        expiresAt: now + DAY_MS,
      });

      await ctx.db.insert("oauthConsent", {
        clientId: "client-0",
        userId: "user-0",
        scopes: ["read"],
        createdAt: now + 2,
        updatedAt: now + 2,
      });

      const reconnectedCodeId = await ctx.db.insert(
        "verification",
        authorizationCodeVerification("user-0", "client-0", now + 3),
      );

      const reconnectedRefreshId = await ctx.db.insert("oauthRefreshToken", {
        token: "reconnected-refresh",
        clientId: "client-0",
        userId: "user-0",
        scopes: ["read"],
        createdAt: now + 3,
        expiresAt: now + DAY_MS,
      });

      const reconnectedAccessId = await ctx.db.insert("oauthAccessToken", {
        token: "reconnected-access",
        clientId: "client-0",
        userId: "user-0",
        scopes: ["read"],
        createdAt: now + 3,
        expiresAt: now + 60_000,
      });

      return {
        remainingConsentCount: remainingConsents.length,
        remainingRefreshCount: remainingRefresh.length,
        remainingAccessCount: remainingAccess.length,
        staleCodeId,
        staleRefreshId,
        reconnectedCodeId,
        reconnectedRefreshId,
        reconnectedAccessId,
      };
    });

    expect(midSweep.remainingConsentCount).toBe(4);
    expect(midSweep.remainingRefreshCount).toBe(0);
    expect(midSweep.remainingAccessCount).toBe(0);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const afterSweep = await t.run(async (ctx) => ({
      consents: (await ctx.db.query("oauthConsent").take(10)).map((row) => ({
        userId: row.userId,
        clientId: row.clientId,
      })),
      staleCode: await ctx.db.get("verification", midSweep.staleCodeId),
      staleRefresh: await ctx.db.get("oauthRefreshToken", midSweep.staleRefreshId),
      reconnectedCode: await ctx.db.get("verification", midSweep.reconnectedCodeId),
      unrelatedVerification: await ctx.db
        .query("verification")
        .withIndex("identifier", (q) => q.eq("identifier", "unrelated-verification"))
        .first(),
      reconnectedRefresh: await ctx.db.get("oauthRefreshToken", midSweep.reconnectedRefreshId),
      reconnectedAccess: await ctx.db.get("oauthAccessToken", midSweep.reconnectedAccessId),
    }));

    expect(afterSweep.consents).toEqual([{ userId: "user-0", clientId: "client-0" }]);
    expect(afterSweep.staleCode).toBeNull();
    expect(afterSweep.staleRefresh).toBeNull();
    expect(afterSweep.reconnectedCode).not.toBeNull();
    expect(afterSweep.unrelatedVerification).not.toBeNull();
    expect(afterSweep.reconnectedRefresh).toBeNull();
    expect(afterSweep.reconnectedAccess).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("revokeUserGrants sweeps pending codes after all of the user's old consents are deleted", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });

  try {
    const t = convexTest(authSchema, authModules);
    const now = Date.now();

    await t.run(async (ctx) => {
      await Promise.all(
        Array.from({ length: 260 }, (_, index) =>
          ctx.db.insert("oauthConsent", {
            clientId: `client-${index}`,
            userId: "revoked-user",
            scopes: ["read"],
            createdAt: now,
            updatedAt: now,
          }),
        ),
      );
      await ctx.db.insert("oauthRefreshToken", {
        token: "revoked-user-old-refresh",
        clientId: "client-0",
        userId: "revoked-user",
        scopes: ["read"],
        createdAt: now,
        expiresAt: now + DAY_MS,
      });
      await ctx.db.insert("oauthAccessToken", {
        token: "revoked-user-old-access",
        clientId: "client-0",
        userId: "revoked-user",
        scopes: ["read"],
        createdAt: now,
        expiresAt: now + 60_000,
      });
      await ctx.db.insert("oauthConsent", {
        clientId: "other-client",
        userId: "other-user",
        scopes: ["read"],
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("oauthRefreshToken", {
        token: "other-user-refresh",
        clientId: "other-client",
        userId: "other-user",
        scopes: ["read"],
        createdAt: now,
        expiresAt: now + DAY_MS,
      });
      await ctx.db.insert(
        "verification",
        authorizationCodeVerification("other-user", "other-client", now),
      );
    });

    await t.mutation(betterAuthApi.oauthGrants.revokeUserGrants, { userId: "revoked-user" });

    const midSweep = await t.run(async (ctx) => {
      const pendingConsents = await ctx.db
        .query("oauthConsent")
        .withIndex("userId", (q) => q.eq("userId", "revoked-user"))
        .take(300);

      const revokedRefresh = await ctx.db
        .query("oauthRefreshToken")
        .withIndex("userId", (q) => q.eq("userId", "revoked-user"))
        .take(10);

      const revokedAccess = await ctx.db
        .query("oauthAccessToken")
        .withIndex("userId", (q) => q.eq("userId", "revoked-user"))
        .take(10);

      const pendingConsent = pendingConsents[0];

      if (!pendingConsent) {
        throw new Error("Expected pending user consents after first revocation batch");
      }

      const staleCodeId = await ctx.db.insert(
        "verification",
        authorizationCodeVerification("revoked-user", pendingConsent.clientId, now + 1),
      );

      await ctx.db.insert("oauthConsent", {
        clientId: "client-0",
        userId: "revoked-user",
        scopes: ["read"],
        createdAt: now + 2,
        updatedAt: now + 2,
      });

      const reconnectedCodeId = await ctx.db.insert(
        "verification",
        authorizationCodeVerification("revoked-user", "client-0", now + 3),
      );

      const reconnectedRefreshId = await ctx.db.insert("oauthRefreshToken", {
        token: "revoked-user-reconnected-refresh",
        clientId: "client-0",
        userId: "revoked-user",
        scopes: ["read"],
        createdAt: now + 3,
        expiresAt: now + DAY_MS,
      });

      return {
        pendingConsentCount: pendingConsents.length,
        revokedRefreshCount: revokedRefresh.length,
        revokedAccessCount: revokedAccess.length,
        staleCodeId,
        reconnectedCodeId,
        reconnectedRefreshId,
      };
    });

    expect(midSweep.pendingConsentCount).toBe(4);
    expect(midSweep.revokedRefreshCount).toBe(0);
    expect(midSweep.revokedAccessCount).toBe(0);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const afterSweep = await t.run(async (ctx) => ({
      revokedUserConsents: (
        await ctx.db
          .query("oauthConsent")
          .withIndex("userId", (q) => q.eq("userId", "revoked-user"))
          .take(10)
      ).map((row) => row.clientId),
      staleCode: await ctx.db.get("verification", midSweep.staleCodeId),
      reconnectedCode: await ctx.db.get("verification", midSweep.reconnectedCodeId),
      reconnectedRefresh: await ctx.db.get("oauthRefreshToken", midSweep.reconnectedRefreshId),
      otherUserConsents: await ctx.db
        .query("oauthConsent")
        .withIndex("userId", (q) => q.eq("userId", "other-user"))
        .take(10),
      otherUserRefresh: await ctx.db
        .query("oauthRefreshToken")
        .withIndex("userId", (q) => q.eq("userId", "other-user"))
        .take(10),
      otherUserCode: await ctx.db
        .query("verification")
        .withIndex("identifier", (q) => q.eq("identifier", `code-other-user-other-client-${now}`))
        .first(),
    }));

    expect(afterSweep.revokedUserConsents).toEqual(["client-0"]);
    expect(afterSweep.staleCode).toBeNull();
    expect(afterSweep.reconnectedCode).not.toBeNull();
    expect(afterSweep.reconnectedRefresh).toBeNull();
    expect(afterSweep.otherUserConsents).toHaveLength(1);
    expect(afterSweep.otherUserRefresh).toHaveLength(1);
    expect(afterSweep.otherUserCode).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
