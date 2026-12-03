/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { createAuthConfig } from "@/convex/auth.config";
import { JWKS_PATH } from "@/convex/lib/jwks";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const APP_URL = "http://localhost:3000";

const CONVEX_SITE_URL = "http://127.0.0.1:3211";

const SECRET = "test-secret-test-secret-test-secret-1";

const ADMIN = { email: "ada@example.com", password: "correct-horse-battery", name: "Ada" };

const REDIRECT_URI = "http://127.0.0.1:43123/callback";

const CODE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

const CODE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const tokenClaims = z.object({ iss: z.string(), aud: z.string(), sub: z.string() });

const providerAudience = z.object({ issuer: z.string(), applicationID: z.string() });

const redirectBody = z.object({ redirect: z.literal(true), url: z.string() });

beforeEach(() => {
  vi.stubEnv("APP_URL", APP_URL);
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("CONVEX_SITE_URL", CONVEX_SITE_URL);
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("AUTH_PROXY_SECRET", SECRET);
  vi.stubEnv("JWKS", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function setUp(): TestConvexApp {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t);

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

function claimsOf(token: string): z.infer<typeof tokenClaims> {
  const payload = token.split(".")[1] ?? "";

  return tokenClaims.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
}

function providersAccepting(token: string): number[] {
  const { iss, aud } = claimsOf(token);

  return createAuthConfig()
    .providers.map((provider) => providerAudience.parse(provider))
    .flatMap((provider, index) =>
      provider.issuer === iss && provider.applicationID === aud ? [index] : [],
    );
}

async function signIn(t: TestConvexApp): Promise<string> {
  await t.action(internal.setup.createAdmin, ADMIN);

  const response = await t.fetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  });

  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token="));

  if (!cookie) throw new Error("Sign-in set no session cookie");

  return cookie;
}

async function registerClient(t: TestConvexApp): Promise<string> {
  const response = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Test assistant",
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });

  expect(response.status).toBe(201);

  return z.object({ client_id: z.string() }).parse(await response.json()).client_id;
}

async function authorizationCode(t: TestConvexApp, cookie: string, clientId: string) {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "read manage offline_access",
    code_challenge: CODE_CHALLENGE,
    code_challenge_method: "S256",
    resource: `${APP_URL}/mcp`,
    state: "state-1",
  });

  const authorize = await t.fetch(`/api/auth/oauth2/authorize?${query}`, {
    headers: { cookie, accept: "application/json" },
  });

  const consentUrl = new URL(redirectBody.parse(await authorize.json()).url, APP_URL);

  expect(consentUrl.pathname).toBe("/consent");

  const consent = await t.fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL, cookie },
    body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
  });

  const callback = new URL(redirectBody.parse(await consent.json()).url);

  return callback.searchParams.get("code") ?? "";
}

async function accessToken(t: TestConvexApp, clientId: string, code: string): Promise<string> {
  const response = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      code_verifier: CODE_VERIFIER,
      resource: `${APP_URL}/mcp`,
    }).toString(),
  });

  expect(response.status).toBe(200);

  return z.object({ access_token: z.string() }).parse(await response.json()).access_token;
}

async function sessionJwt(t: TestConvexApp, cookie: string): Promise<string> {
  const response = await t.fetch("/api/auth/convex/token", { headers: { cookie } });

  return z.object({ token: z.string() }).parse(await response.json()).token;
}

test("an MCP client discovers the authorization server from the protected resource metadata", async () => {
  const t = setUp();

  const resource = await t.fetch("/.well-known/oauth-protected-resource/mcp");

  expect(await resource.json()).toMatchObject({
    resource: `${APP_URL}/mcp`,
    authorization_servers: [`${APP_URL}/api/auth`],
    scopes_supported: ["read", "manage"],
  });

  const server = await t.fetch("/.well-known/oauth-authorization-server/api/auth");

  expect(await server.json()).toMatchObject({
    issuer: `${APP_URL}/api/auth`,
    registration_endpoint: `${APP_URL}/api/auth/oauth2/register`,
    client_id_metadata_document_supported: true,
    grant_types_supported: ["authorization_code", "refresh_token"],
  });
});

test("Convex accepts an MCP access token only through the MCP provider, and a session JWT only through the session provider", async () => {
  const t = setUp();
  const cookie = await signIn(t);
  const clientId = await registerClient(t);
  const code = await authorizationCode(t, cookie, clientId);
  const token = await accessToken(t, clientId, code);
  const session = await sessionJwt(t, cookie);

  expect(createAuthConfig().providers).toHaveLength(2);
  expect(claimsOf(token)).toMatchObject({ aud: `${APP_URL}/mcp`, iss: `${APP_URL}/api/auth` });
  expect(claimsOf(token).sub).toBe(claimsOf(session).sub);
  expect(providersAccepting(token)).toEqual([1]);
  expect(providersAccepting(session)).toEqual([0]);
  expect(await servedKeyIds(t)).toContain(keyIdOf(token));
});

test("the JWT plugin's session token route stays off", async () => {
  const t = setUp();
  const cookie = await signIn(t);

  const response = await t.fetch("/api/auth/token", { headers: { cookie } });

  expect(response.status).toBe(404);
});

test("without an app URL outside local mode, Convex trusts only session JWTs", () => {
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://deployment.convex.cloud");

  expect(createAuthConfig().providers).toHaveLength(1);
});
