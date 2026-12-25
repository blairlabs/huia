/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api, components, internal } from "@/convex/_generated/api";
import { createAuthConfig } from "@/convex/auth.config";
import { JWKS_PATH } from "@/convex/lib/jwks";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import { insertAdmin, insertOrganization } from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import {
  APP_URL,
  CLIENT_METADATA,
  CONVEX_SITE_URL,
  MCP_TEST_ENV,
  claimsOf,
  connectAssistant,
} from "@/convex/test/mcpOAuth.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const providerAudience = z.object({ issuer: z.string(), applicationID: z.string() });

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

async function servedKeyIds(t: TestConvexApp): Promise<string[]> {
  const response = await t.fetch(JWKS_PATH);

  const { keys } = z
    .object({ keys: z.array(z.object({ kid: z.string() })) })
    .parse(await response.json());

  return keys.map((key) => key.kid);
}

function keyIdOf(token: string): string {
  const header = token.split(".")[0] ?? "";

  return z
    .object({ kid: z.string() })
    .parse(JSON.parse(Buffer.from(header, "base64url").toString("utf8"))).kid;
}

function providersAccepting(token: string): number[] {
  const { iss, aud } = claimsOf(token);

  return createAuthConfig()
    .providers.map((provider) => providerAudience.parse(provider))
    .flatMap((provider, index) =>
      provider.issuer === iss && provider.applicationID === aud ? [index] : [],
    );
}

async function sessionJwt(t: TestConvexApp, cookie: string): Promise<string> {
  const response = await t.fetch("/api/auth/convex/token", { headers: { cookie } });

  return z.object({ token: z.string() }).parse(await response.json()).token;
}

test("an MCP client discovers the authorization server from the protected resource metadata", async () => {
  const t = setUp();
  await t.run(insertOrganization);

  const resource = await t.fetch("/.well-known/oauth-protected-resource/mcp");

  expect(await resource.json()).toMatchObject({
    resource: `${APP_URL}/mcp`,
    authorization_servers: [`${APP_URL}/api/auth`],
    scopes_supported: ["read", "manage"],
    dpop_signing_alg_values_supported: [],
  });

  const server = await t.fetch("/.well-known/oauth-authorization-server/api/auth");

  expect(await server.json()).toMatchObject({
    issuer: `${APP_URL}/api/auth`,
    registration_endpoint: `${APP_URL}/api/auth/oauth2/register`,
    client_id_metadata_document_supported: true,
    grant_types_supported: ["authorization_code", "refresh_token"],
    scopes_supported: ["offline_access", "read", "manage"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    dpop_signing_alg_values_supported: [],
  });
});

test("an MCP access token carries only the MCP provider's issuer and audience, and a session JWT only the session provider's", async () => {
  const t = setUp();
  const { cookie, tokens } = await connectAssistant(t);
  const token = tokens.access_token;
  const session = await sessionJwt(t, cookie);

  expect(createAuthConfig().providers).toHaveLength(2);
  expect(claimsOf(token)).toMatchObject({ aud: `${APP_URL}/mcp`, iss: `${APP_URL}/api/auth` });
  expect(claimsOf(token).sub).toBe(claimsOf(session).sub);
  expect(providersAccepting(token)).toEqual([1]);
  expect(providersAccepting(session)).toEqual([0]);
  expect(await servedKeyIds(t)).toContain(keyIdOf(token));
});

test("with a static JWKS, MCP access tokens are signed with the static key, not a newer one in the database", async () => {
  const t = setUp();
  const [staticKey] = await t.action(internal.authKeys.getLatestJwks, {});

  vi.stubEnv("JWKS", JSON.stringify([staticKey]));
  await t.action(internal.authKeys.rotateKeys, {});

  const token = (await connectAssistant(t)).tokens.access_token;

  expect(keyIdOf(token)).toBe(staticKey?.id);
  expect(await servedKeyIds(t)).toEqual([staticKey?.id]);
});

test.each([
  ["a back-channel logout URL", { backchannel_logout_uri: "https://client.example/logout" }],
  ["DPoP-bound tokens, which Convex can't check", { dpop_bound_access_tokens: true }],
  [
    "private_key_jwt, whose one-time assertions Convex can't store",
    {
      token_endpoint_auth_method: " private_key_jwt ",
      jwks: {
        keys: [
          {
            kty: "EC",
            crv: "P-256",
            x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU",
            y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0",
            alg: "ES256",
            use: "sig",
          },
        ],
      },
    },
  ],
])("dynamic registration refuses %s", async (_label, metadata) => {
  const t = setUp();
  await t.run(insertOrganization);

  const response = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...CLIENT_METADATA, ...metadata }),
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_client_metadata" });
});

test("a signed-in person can't reach the Better Auth routes Huia keeps off: client editing (it could set a back-channel logout URL), the JWT plugin's session token, and consent editing (it would skip Huia's revocation cleanup)", async () => {
  const t = setUp();
  const { cookie } = await connectAssistant(t);

  const consentId = await t.run(async (ctx) => {
    const consent: unknown = await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "oauthConsent",
      where: [],
    });

    return z.object({ _id: z.string() }).parse(consent)._id;
  });

  expect((await t.fetch("/api/auth/token", { headers: { cookie } })).status).toBe(404);

  const client = { ...CLIENT_METADATA, backchannel_logout_uri: "https://client.example/logout" };
  const consentEdit = { id: consentId, update: { scopes: ["read"] } };

  for (const [path, body] of [
    ["/api/auth/oauth2/create-client", client],
    ["/api/auth/oauth2/update-client", client],
    ["/api/auth/oauth2/update-consent", consentEdit],
    ["/api/auth/oauth2/delete-consent", consentEdit],
  ] as const) {
    const response = await t.fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_URL, cookie },
      body: JSON.stringify(body),
    });

    expect({ path, status: response.status }).toEqual({ path, status: 404 });
  }
});

test("without an app URL outside local mode, Convex trusts only session JWTs", () => {
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://deployment.convex.cloud");

  expect(createAuthConfig().providers).toHaveLength(1);
});

async function adminSubject(t: TestConvexApp): Promise<string> {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return (await insertAdmin(ctx, org._id)).user.subject;
  });
}

function mcpCaller(t: TestConvexApp, subject: string, scope: string) {
  return t.withIdentity({ issuer: `${APP_URL}/api/auth`, subject, scope });
}

test("an MCP token granted read can read through a member query but can't change anything", async () => {
  const t = setUp();
  const { caller } = await connectAssistant(t, "read offline_access");

  await expect(caller.query(api.organizations.get, {})).resolves.toMatchObject({});
  await expect(caller.query(api.memberships.current, {})).resolves.toEqual({
    kind: "member",
    role: "admin",
  });
  await expect(
    caller.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" }),
  ).rejects.toThrow("only given read access");
});

test("an MCP token granted manage can read and change what the person's role allows, and the change is logged against the person via the assistant", async () => {
  const t = setUp();
  const { caller, tokens } = await connectAssistant(t, "manage offline_access");

  await expect(caller.query(api.organizations.get, {})).resolves.toMatchObject({});
  await caller.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" });

  const org = await t.run(async (ctx) => await ctx.db.query("organizations").first());

  expect(org?.timeZone).toBe("Europe/London");

  await t
    .withIdentity({ issuer: CONVEX_SITE_URL, subject: claimsOf(tokens.access_token).sub })
    .mutation(api.organizations.updateTimeZone, { timeZone: "Pacific/Auckland" });

  const entries = await t.run(async (ctx) => await ctx.db.query("auditLog").order("asc").take(10));

  expect(entries.map(({ actorName, via }) => ({ actorName, via }))).toEqual([
    { actorName: "Ada", via: { kind: "mcp", clientName: "Test assistant" } },
    { actorName: "Ada", via: undefined },
  ]);
});

test("a DPoP-bound MCP token is refused, because Convex can't check the proof of possession", async () => {
  const t = setUp();
  const subject = await adminSubject(t);

  const caller = t.withIdentity({
    issuer: `${APP_URL}/api/auth`,
    subject,
    scope: "read manage",
    "cnf.jkt": "0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I",
  });

  await expect(caller.query(api.organizations.get, {})).rejects.toThrow(
    "Reconnect it without DPoP",
  );
});

test("an MCP token from Huia's issuer with malformed claims is a defect, not a grant check", async () => {
  const t = setUp();
  const subject = await adminSubject(t);

  const caller = t.withIdentity({ issuer: `${APP_URL}/api/auth`, subject, scope: 42 });

  await expect(caller.query(api.organizations.get, {})).rejects.toThrow(
    "An MCP access token from Huia's issuer has malformed claims: scope",
  );
});

test("a static JWKS without private keys stops Better Auth with a defect naming the variable", async () => {
  const t = setUp();
  const [latestKey] = await t.action(internal.authKeys.getLatestJwks, {});

  vi.stubEnv("JWKS", JSON.stringify([{ id: latestKey?.id, publicKey: latestKey?.publicKey }]));

  await expect(t.action(internal.authKeys.getLatestJwks, {})).rejects.toThrow(
    "JWKS does not list signing keys",
  );
});

test("an MCP token granted neither scope can't read the organisation", async () => {
  const t = setUp();
  const subject = await adminSubject(t);

  await expect(mcpCaller(t, subject, "openid").query(api.organizations.get, {})).rejects.toThrow(
    "access to read",
  );
});

test("a session JWT carries no scope and keeps the person's full role", async () => {
  const t = setUp();
  const subject = await adminSubject(t);
  const caller = t.withIdentity({ issuer: CONVEX_SITE_URL, subject });

  await caller.mutation(api.organizations.updateTimeZone, { timeZone: "Europe/London" });

  await expect(caller.query(api.organizations.get, {})).resolves.toMatchObject({
    timeZone: "Europe/London",
  });
});
