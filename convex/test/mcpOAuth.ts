import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import type { TestConvexApp } from "@/convex/test/huiaFixtures";
import { clientIpHeaderName } from "@/shared/auth";

export const APP_URL = "http://localhost:3000";

export const CONVEX_SITE_URL = "http://127.0.0.1:3211";

export const SECRET = "test-secret-test-secret-test-secret-1";

export const ADMIN = { email: "ada@example.com", password: "correct-horse-battery", name: "Ada" };

const REDIRECT_URI = "http://127.0.0.1:43123/callback";

const CODE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

const CODE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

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

export const tokenResponse = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});

export const MCP_TEST_ENV = {
  APP_URL,
  CONVEX_CLOUD_URL: "http://127.0.0.1:3210",
  CONVEX_SITE_URL,
  BETTER_AUTH_SECRET: SECRET,
  AUTH_PROXY_SECRET: SECRET,
  JWKS: "",
};

function expectStatus(response: Response, status: number, step: string): void {
  if (response.status !== status) {
    throw new Error(`${step} answered ${response.status}, expected ${status}`);
  }
}

export function fromClientIp(ip: string) {
  return { [clientIpHeaderName(SECRET)]: ip };
}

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

export async function signInAdmin(t: TestConvexApp): Promise<string> {
  await t.action(internal.setup.createAdmin, ADMIN);

  return await signIn(t);
}

export async function registerClient(t: TestConvexApp): Promise<string> {
  const response = await t.fetch("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(CLIENT_METADATA),
  });

  expectStatus(response, 201, "Client registration");

  return z.object({ client_id: z.string() }).parse(await response.json()).client_id;
}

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

export async function exchangeCode(t: TestConvexApp, clientId: string, code: string) {
  const response = await t.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: codeExchangeBody(clientId, code),
  });

  expectStatus(response, 200, "Code exchange");

  return tokenResponse.parse(await response.json());
}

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

export function claimsOf(token: string): z.infer<typeof accessTokenClaims> {
  const payload = token.split(".")[1] ?? "";

  return accessTokenClaims.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
}

export function callerFor(t: TestConvexApp, accessToken: string) {
  const { iss, sub, scope, client_id, huia_issued_at } = claimsOf(accessToken);

  return t.withIdentity({ issuer: iss, subject: sub, scope, client_id, huia_issued_at });
}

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
