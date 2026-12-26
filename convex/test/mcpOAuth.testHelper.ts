/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { Result } from "effect";
import { vi } from "vite-plus/test";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { clientIpHeaderName } from "@/shared/auth";
import { parseJson } from "@/shared/json";

/** Base application URL used as origin and MCP resource base in OAuth test helpers. */
export const APP_URL = "http://localhost:3000";

/** Local Convex HTTP site URL used in MCP OAuth test environments. */
export const CONVEX_SITE_URL = "http://127.0.0.1:3211";

/** Shared signing and auth-proxy test secret for Better Auth and client IP headers. */
export const SECRET = "test-secret-test-secret-test-secret-1";

/** Default Admin credentials used when seeding and signing into MCP OAuth tests. */
export const ADMIN = { email: "ada@example.com", password: "correct-horse-battery", name: "Ada" };

/** Better Auth's hash of `ADMIN.password`, precomputed because hashing takes about 60 ms. Sign-in still checks the password against it. */
const ADMIN_PASSWORD_HASH =
  "b9f6148f7667c22c13fa40333a53a87b:717eaf9847221584f3473458cec05d477d7881c9fe7ce4e70d5e9cd4f2490368dfb2ee9d3149aa094c8e69b469592a3147bb415da4010f1cc8ed3cee6fd15214";

const REDIRECT_URI = "http://127.0.0.1:43123/callback";

const CODE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

const CODE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

/** Dynamic OAuth client registration payload representing a public PKCE AI assistant client. */
export const CLIENT_METADATA = {
  client_name: "Test assistant",
  redirect_uris: [REDIRECT_URI],
  token_endpoint_auth_method: "none",
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
};

const redirectBody = z.object({ redirect: z.literal(true), url: z.string() });

const accessTokenClaims = z.object({
  iss: z.string(),
  aud: z.string(),
  sub: z.string(),
  scope: z.string().default(""),
  client_id: z.string().default(""),
  huia_issued_at: z.number().default(0),
  iat: z.number(),
  exp: z.number(),
});

/** Zod schema validating OAuth token endpoint responses containing access, refresh, and expiry fields. */
export const tokenResponse = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});

const MCP_TEST_ENV = {
  APP_URL,
  CONVEX_CLOUD_URL: "http://127.0.0.1:3210",
  CONVEX_SITE_URL,
  BETTER_AUTH_SECRET: SECRET,
  AUTH_PROXY_SECRET: SECRET,
  JWKS: "",
};

const convexModules = import.meta.glob([
  "/convex/**/*.ts",
  "!/convex/**/*.test.ts",
  "!/convex/betterAuth/**",
]);

const betterAuthModules = import.meta.glob("/convex/betterAuth/**/*.ts");

/** Stubs the MCP OAuth environment and creates a Convex test app with the rate limiter and Better Auth registered. */
export function createMcpOAuthApp(): TestConvexApp {
  for (const [name, value] of Object.entries(MCP_TEST_ENV)) vi.stubEnv(name, value);

  const t = convexTest(schema, convexModules);

  registerRateLimiter(t);
  registerBetterAuth(t, betterAuthModules);

  return t;
}

function expectStatus(response: Response, status: number, step: string): void {
  if (response.status !== status) {
    throw new Error(`${step} answered ${response.status}, expected ${status}`);
  }
}

/** Build the client-IP header, named with the auth proxy secret, for a test request. */
export function fromClientIp(ip: string) {
  return { [clientIpHeaderName(SECRET)]: ip };
}

/** Sign in via email and password and return the session cookie pair, throwing if none is set. */
export async function signIn(
  t: TestConvexApp,
  person: { email: string; password: string } = ADMIN,
): Promise<string> {
  const response = await t.fetch("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL },
    body: JSON.stringify({ email: person.email, password: person.password }),
  });

  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token="));

  if (!cookie) throw new Error("Sign-in set no session cookie");

  return cookie;
}

/** Seed the default test Admin account and return its signed-in session cookie pair. */
export async function signInAdmin(t: TestConvexApp): Promise<string> {
  await t.mutation(internal.setup.saveAdmin, {
    email: ADMIN.email,
    name: ADMIN.name,
    passwordHash: ADMIN_PASSWORD_HASH,
  });

  return await signIn(t);
}

/** Dynamically register the test AI assistant OAuth client and return its `client_id`. */
export async function registerClient(t: TestConvexApp): Promise<string> {
  const response = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(CLIENT_METADATA),
  });

  expectStatus(response, 201, "Client registration");

  return z.object({ client_id: z.string() }).parse(await response.json()).client_id;
}

/** Build OAuth authorization query parameters with S256 PKCE targeting the MCP resource. */
export function authorizeQuery(clientId: string, scope: string): URLSearchParams {
  return new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope,
    code_challenge: CODE_CHALLENGE,
    code_challenge_method: "S256",
    resource: `${APP_URL}/mcp`,
    state: "state-1",
  });
}

/** Start an OAuth authorize request and return the raw query string from the `/consent` redirect. */
export async function consentQuery(
  t: TestConvexApp,
  cookie: string,
  clientId: string,
  scope: string,
): Promise<string> {
  const authorize = await t.fetch(`/api/auth/oauth2/authorize?${authorizeQuery(clientId, scope)}`, {
    headers: { cookie, accept: "application/json" },
  });

  const consentUrl = new URL(redirectBody.parse(await authorize.json()).url, APP_URL);

  if (consentUrl.pathname !== "/consent") {
    throw new Error(`Authorize sent the person to ${consentUrl.pathname}, not /consent`);
  }

  return consentUrl.search.slice(1);
}

/** Re-authorize an already-consented client with full MCP scopes and return the callback authorization code. */
export async function reauthorizationCode(
  t: TestConvexApp,
  cookie: string,
  clientId: string,
): Promise<string> {
  const query = authorizeQuery(clientId, "read manage offline_access");

  const authorize = await t.fetch(`/api/auth/oauth2/authorize?${query}`, {
    headers: { cookie, accept: "application/json" },
  });

  const callback = new URL(redirectBody.parse(await authorize.json()).url);

  return callback.searchParams.get("code") ?? "";
}

/** Submit an accept or deny decision to the OAuth consent endpoint with the user's session cookie. */
export async function answerConsent(
  t: TestConvexApp,
  cookie: string,
  oauthQuery: string,
  accept: boolean,
): Promise<Response> {
  return await t.fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { "content-type": "application/json", origin: APP_URL, cookie },
    body: JSON.stringify({ accept, oauth_query: oauthQuery }),
  });
}

/** Drive the authorize and consent approval flow for a client and return the issued authorization code. */
export async function authorizationCode(
  t: TestConvexApp,
  cookie: string,
  clientId: string,
  scope = "read manage offline_access",
): Promise<string> {
  const consent = await answerConsent(
    t,
    cookie,
    await consentQuery(t, cookie, clientId, scope),
    true,
  );

  const callback = new URL(redirectBody.parse(await consent.json()).url);

  return callback.searchParams.get("code") ?? "";
}

/** Serialize the `authorization_code` token request body with the test PKCE verifier and MCP resource. */
export function codeExchangeBody(clientId: string, code: string): string {
  return new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_verifier: CODE_VERIFIER,
    resource: `${APP_URL}/mcp`,
  }).toString();
}

/** Exchange an authorization code at the OAuth token endpoint and return parsed tokens. */
export async function exchangeCode(t: TestConvexApp, clientId: string, code: string) {
  const response = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(clientId, code),
  });

  expectStatus(response, 200, "Code exchange");

  return tokenResponse.parse(await response.json());
}

/** Post a `refresh_token` grant request for the MCP resource and return the raw HTTP response. */
export async function refreshTokens(
  t: TestConvexApp,
  clientId: string,
  refreshToken: string,
): Promise<Response> {
  return await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      resource: `${APP_URL}/mcp`,
    }).toString(),
  });
}

/** Decode and validate the JWT payload claims from an OAuth access token. */
export function claimsOf(token: string): z.infer<typeof accessTokenClaims> {
  const payload = token.split(".")[1] ?? "";

  return accessTokenClaims.parse(
    Result.getOrThrow(parseJson(Buffer.from(payload, "base64url").toString("utf8"))),
  );
}

/** Return a Convex test client authenticated with the identity claims from an MCP access token. */
export function callerFor(t: TestConvexApp, accessToken: string) {
  const { iss, sub, scope, client_id, huia_issued_at } = claimsOf(accessToken);

  return t.withIdentity({ issuer: iss, subject: sub, scope, client_id, huia_issued_at });
}

/** End-to-end test helper that signs in an Admin, registers and authorizes an AI assistant, and returns its authenticated caller. */
export async function connectAssistant(t: TestConvexApp, scope = "read manage offline_access") {
  const cookie = await signInAdmin(t);
  const clientId = await registerClient(t);

  const tokens = await exchangeCode(
    t,
    clientId,
    await authorizationCode(t, cookie, clientId, scope),
  );

  return { cookie, clientId, tokens, caller: callerFor(t, tokens.access_token) };
}
