/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import { Client, StreamableHTTPClientTransport, auth } from "@modelcontextprotocol/client";
import type {
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { Data, Result } from "effect";
import { z } from "zod";
import { shouldNeverHappen } from "../shared/defects.ts";
import { createPngOfSize } from "../shared/image-test-fixtures.ts";
import { parseJson } from "../shared/json.ts";
import { exitOnError } from "./lib/cli.ts";
import { errnoCode } from "./lib/errno.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

const CIMD_CLIENT_ID = "https://vscode.dev/oauth/client-metadata.json";

const CIMD_REDIRECT_URL = "http://127.0.0.1:33418/";

const DCR_REDIRECT_URL = "http://127.0.0.1:43123/callback";

type Registration = "dcr" | "cimd";

type Identity = { userId: string | null; orgName: string; timeZone: string };

const READ_ONLY_DENIAL = "was only given read access";

const SCOPES: Record<Registration, string> = {
  dcr: "read offline_access",
  cimd: "read manage offline_access",
};

const currentUser = makeFunctionReference<"query", Record<string, never>, { _id: string } | null>(
  "users:current",
);

const currentOrganization = makeFunctionReference<
  "query",
  Record<string, never>,
  { name: string; timeZone: string }
>("organizations:get");

const updateTimeZone = makeFunctionReference<"mutation", { timeZone: string }, null>(
  "organizations:updateTimeZone",
);

/** Failure returned when a setup or I/O step of the OAuth check cannot complete, as opposed to a failed `check()` assertion. */
class McpOauthCheckError extends Data.TaggedError("McpOauthCheckError")<{
  readonly operation:
    | "parseArgs"
    | "readEnvLocal"
    | "jwtClaims"
    | "signIn"
    | "sessionJwt"
    | "redirectTarget"
    | "consent"
    | "refresh"
    | "writeOutcome";
  readonly reason:
    | "MissingArguments"
    | "ReadFailed"
    | "MissingVariable"
    | "NotJwt"
    | "InvalidClaims"
    | "UnexpectedBody"
    | "NoSessionCookie"
    | "WriteFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) shouldNeverHappen(`FAILED: ${message}`);

  console.log(`ok - ${message}`);
}

function readEnvLocal(name: string): Result.Result<string, McpOauthCheckError> {
  const file = path.join(ROOT, ".env.local");
  let content: string;

  try {
    content = readFileSync(file, "utf8");
  } catch (cause) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "readEnvLocal",
        reason: "ReadFailed",
        message: `${file} could not be read (${errnoCode(cause) ?? "unknown error"}). Run pnpm dev once to create it.`,
        cause,
      }),
    );
  }

  const line = content.split("\n").find((entry) => entry.startsWith(`${name}=`));

  if (!line) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "readEnvLocal",
        reason: "MissingVariable",
        message: `${name} is not in .env.local. Run pnpm dev once to set it.`,
      }),
    );
  }

  return Result.succeed(line.slice(name.length + 1).trim());
}

const accessTokenClaims = z.object({
  iss: z.string(),
  aud: z.string(),
  azp: z.string(),
  iat: z.number(),
  exp: z.number(),
});

const redirectBody = z.object({ redirect: z.boolean().optional(), url: z.string().optional() });

function jwtClaims(
  token: string,
): Result.Result<z.infer<typeof accessTokenClaims>, McpOauthCheckError> {
  const [, payload] = token.split(".");

  if (!payload) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "jwtClaims",
        reason: "NotJwt",
        message:
          "The access token is not a JWT. Check that the authorization server issues JWT access tokens.",
      }),
    );
  }

  const parsed = parseJson(Buffer.from(payload, "base64url").toString("utf8"));
  const claims = Result.isSuccess(parsed) ? accessTokenClaims.safeParse(parsed.success) : undefined;

  if (claims?.success !== true) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "jwtClaims",
        reason: "InvalidClaims",
        message:
          "The access token payload is missing the iss, aud, azp, iat or exp claims. Check the authorization server's token claims.",
        cause: Result.isFailure(parsed) ? parsed.failure : claims?.error,
      }),
    );
  }

  return Result.succeed(claims.data);
}

async function readBody<T>(
  operation: McpOauthCheckError["operation"],
  response: Response,
  schema: z.ZodType<T>,
): Promise<Result.Result<T, McpOauthCheckError>> {
  const parsed = parseJson(await response.text());
  const body = Result.isSuccess(parsed) ? schema.safeParse(parsed.success) : undefined;

  if (body?.success !== true) {
    return Result.fail(
      new McpOauthCheckError({
        operation,
        reason: "UnexpectedBody",
        message: `${operation} got a response (${response.status}) that is not the expected JSON. Check the app's auth endpoints.`,
        cause: Result.isFailure(parsed) ? parsed.failure : body?.error,
      }),
    );
  }

  return Result.succeed(body.data);
}

class MemoryProvider implements OAuthClientProvider {
  authorizationUrl: URL | undefined;
  private client: StoredOAuthClientInformation | undefined;
  private stored: StoredOAuthTokens | undefined;
  private verifier = "";
  private discovery: OAuthDiscoveryState | undefined;
  readonly clientMetadataUrl: string | undefined;
  private readonly redirect: string;

  constructor(registration: Registration) {
    this.clientMetadataUrl = registration === "cimd" ? CIMD_CLIENT_ID : undefined;
    this.redirect = registration === "cimd" ? CIMD_REDIRECT_URL : DCR_REDIRECT_URL;
  }

  get redirectUrl(): string {
    return this.redirect;
  }

  get clientMetadata() {
    return {
      client_name: "Huia MCP spike",
      redirect_uris: [this.redirect],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  clientInformation() {
    return this.client;
  }

  saveClientInformation(client: StoredOAuthClientInformation) {
    this.client = client;
  }

  tokens() {
    return this.stored;
  }

  saveTokens(tokens: StoredOAuthTokens) {
    this.stored = tokens;
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }

  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }

  codeVerifier() {
    return this.verifier;
  }

  saveDiscoveryState(state: OAuthDiscoveryState) {
    this.discovery = state;
  }

  discoveryState() {
    return this.discovery;
  }
}

async function signIn(
  appUrl: string,
  email: string,
  password: string,
): Promise<Result.Result<string, McpOauthCheckError>> {
  const response = await fetch(`${appUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: appUrl },
    body: JSON.stringify({ email, password }),
  });

  check(response.ok, `email and password sign-in returns ${response.status}`);

  const cookie = response.headers
    .getSetCookie()
    .map((header) => header.split(";")[0] ?? "")
    .find((pair) => pair.startsWith("better-auth.session_token="));

  if (!cookie) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "signIn",
        reason: "NoSessionCookie",
        message: "Sign-in set no session cookie. Check the email, password and app URL.",
      }),
    );
  }

  return Result.succeed(cookie);
}

async function sessionJwt(
  appUrl: string,
  cookie: string,
): Promise<Result.Result<string, McpOauthCheckError>> {
  const response = await fetch(`${appUrl}/api/auth/convex/token`, { headers: { cookie } });
  const body = await readBody("sessionJwt", response, z.object({ token: z.string() }));

  return Result.map(body, ({ token }) => token);
}

async function redirectTarget(
  response: Response,
): Promise<Result.Result<string | null, McpOauthCheckError>> {
  if (response.status === 302) return Result.succeed(response.headers.get("location"));

  const body = await readBody("redirectTarget", response, redirectBody);

  return Result.map(body, ({ redirect, url }) => (redirect ? (url ?? null) : null));
}

async function consent(
  appUrl: string,
  cookie: string,
  authorizationUrl: URL,
): Promise<Result.Result<URL, McpOauthCheckError>> {
  const authorize = await fetch(authorizationUrl, { headers: { cookie }, redirect: "manual" });
  const consentLocation = await redirectTarget(authorize);

  if (Result.isFailure(consentLocation)) return Result.fail(consentLocation.failure);

  check(
    consentLocation.success?.startsWith("/consent?") === true,
    `authorize sends a signed-in person to the consent page`,
  );

  const oauthQuery = new URL(consentLocation.success, appUrl).search.slice(1);

  const accepted = await fetch(`${appUrl}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: appUrl, cookie },
    body: JSON.stringify({ accept: true, oauth_query: oauthQuery }),
  });

  const body = await readBody("consent", accepted, z.object({ url: z.string() }));

  if (Result.isFailure(body)) return Result.fail(body.failure);

  check(accepted.ok, "consent returns the client redirect");

  return Result.succeed(new URL(body.success.url));
}

async function identityFor(convexUrl: string, token: string): Promise<Identity> {
  const client = new ConvexHttpClient(convexUrl);
  client.setAuth(token);

  const user = await client.query(currentUser, {});
  const org = await client.query(currentOrganization, {});

  return { userId: user?._id ?? null, orgName: org.name, timeZone: org.timeZone };
}

async function connect(
  appUrl: string,
  cookie: string,
  registration: Registration,
): Promise<Result.Result<StoredOAuthTokens, McpOauthCheckError>> {
  const serverUrl = `${appUrl}/mcp`;
  const provider = new MemoryProvider(registration);

  const started = await auth(provider, { serverUrl, scope: SCOPES[registration] });

  check(started === "REDIRECT", `${registration}: discovery and registration lead to authorize`);

  const client = provider.clientInformation();

  check(
    registration === "cimd"
      ? client?.client_id === CIMD_CLIENT_ID
      : client?.client_id !== undefined && !client.client_id.startsWith("https://"),
    `${registration}: the client id is ${client?.client_id}`,
  );

  check(
    provider.authorizationUrl !== undefined,
    `${registration}: the client is sent to authorize`,
  );

  const callback = await consent(appUrl, cookie, provider.authorizationUrl);

  if (Result.isFailure(callback)) return Result.fail(callback.failure);
  const code = callback.success.searchParams.get("code");
  const iss = callback.success.searchParams.get("iss");

  check(
    code !== null && code !== "" && iss !== null && iss !== "",
    `${registration}: the consent redirect carries code and iss (${callback.success.href})`,
  );

  const finished = await auth(provider, { serverUrl, authorizationCode: code, iss });

  check(finished === "AUTHORIZED", `${registration}: the code is exchanged for tokens`);

  const tokens = provider.tokens();

  check(tokens !== undefined, `${registration}: the tokens were saved`);

  return Result.succeed(tokens);
}

async function refresh(
  appUrl: string,
  tokens: StoredOAuthTokens,
  clientId: string,
): Promise<Result.Result<void, McpOauthCheckError>> {
  const response = await fetch(`${appUrl}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token ?? "",
      client_id: clientId,
      resource: `${appUrl}/mcp`,
    }),
  });

  check(response.ok, "the refresh token is accepted");

  const body = await readBody(
    "refresh",
    response,
    z.object({ access_token: z.string(), refresh_token: z.string() }),
  );

  if (Result.isFailure(body)) return Result.fail(body.failure);

  check(body.success.refresh_token !== tokens.refresh_token, "the refresh token rotates");

  return Result.succeed(undefined);
}

async function audienceCheck(appUrl: string, token: string): Promise<number> {
  const handler = createMcpProtectedRequestHandler(
    {
      issuer: `${appUrl}/api/auth`,
      audience: `${appUrl}/mcp`,
      jwksUrl: `${appUrl}/api/auth/jwks`,
    },
    () => new Response(null, { status: 204 }),
  );

  const response = await handler(
    new Request(`${appUrl}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    }),
  );

  return response.status;
}

async function writeOutcome(
  client: ConvexHttpClient,
  timeZone: string,
): Promise<Result.Result<"allowed" | "refused", McpOauthCheckError>> {
  try {
    await client.mutation(updateTimeZone, { timeZone });

    return Result.succeed("allowed");
  } catch (cause) {
    if (!(cause instanceof Error)) throw cause;

    if (cause.message.includes(READ_ONLY_DENIAL)) return Result.succeed("refused");

    return Result.fail(
      new McpOauthCheckError({
        operation: "writeOutcome",
        reason: "WriteFailed",
        message: `The time zone update failed for a reason other than read-only access: ${cause.message}`,
        cause,
      }),
    );
  }
}

async function checkMcpEndpointGuards(appUrl: string) {
  const getRes = await fetch(`${appUrl}/mcp`, { method: "GET" });
  check(getRes.status === 405, `GET /mcp returns 405 (got ${getRes.status})`);

  const deleteRes = await fetch(`${appUrl}/mcp`, { method: "DELETE" });
  check(deleteRes.status === 405, `DELETE /mcp returns 405 (got ${deleteRes.status})`);

  const optionsRes = await fetch(`${appUrl}/mcp`, { method: "OPTIONS" });
  check(optionsRes.status === 405, `OPTIONS /mcp returns 405 (got ${optionsRes.status})`);

  const sseRes = await fetch(`${appUrl}/sse`, { method: "GET" });
  check(sseRes.status === 404, `GET /sse returns 404 (got ${sseRes.status})`);

  const badOrigin = await fetch(`${appUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });

  check(
    badOrigin.status === 403,
    `POST /mcp rejects foreign Origin with 403 (got ${badOrigin.status})`,
  );

  const unauth = await fetch(`${appUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });

  const wwwAuth = unauth.headers.get("www-authenticate") ?? "";

  check(
    unauth.status === 401 &&
      wwwAuth.includes(`${appUrl}/.well-known/oauth-protected-resource/mcp`) &&
      wwwAuth.includes("read") &&
      wwwAuth.includes("manage"),
    "unauthenticated POST /mcp returns 401 with WWW-Authenticate metadata URL and scopes",
  );
}

async function checkMcpToolCalls(
  appUrl: string,
  accessToken: string,
  expectedOrgName: string,
  registration: Registration,
) {
  const contentTypes: string[] = [];

  const transport = new StreamableHTTPClientTransport(new URL(`${appUrl}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      const contentType = response.headers.get("content-type");

      if (contentType) contentTypes.push(contentType);

      return response;
    },
  });

  const client = new Client({ name: "huia-e2e-mcp-client", version: "1.0.0" });
  await client.connect(transport);

  try {
    const instructions = client.getInstructions() ?? "";

    check(
      instructions.includes(expectedOrgName) && instructions.includes("NZD"),
      `${registration}: /mcp returns live server instructions for ${expectedOrgName}`,
    );

    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name);

    check(
      names.includes("fetch") &&
        names.includes("list_events") &&
        names.includes("list_audit_log_targets") &&
        names.includes("list_disputed_tickets") &&
        names.includes("search_door_list") &&
        names.length >= 15,
      `${registration}: tools/list exposes ${names.length} tools`,
    );

    const hasManage = SCOPES[registration].includes("manage");

    check(
      names.includes("create_event") === hasManage &&
        names.includes("set_event_image") === hasManage &&
        names.includes("set_organization_icon") === hasManage &&
        names.includes("set_organization_logo") === hasManage,
      `${registration}: tools/list ${hasManage ? "includes" : "hides"} write and image tools for scope "${SCOPES[registration]}"`,
    );

    if (hasManage) {
      const created = await client.callTool({
        name: "create_event",
        arguments: { name: "MCP E2E Smoke Event" },
      });

      const createdEvent = z
        .object({ id: z.string(), status: z.literal("draft") })
        .parse(created.structuredContent);

      check(
        createdEvent.status === "draft",
        `${registration}: tools/call create_event creates draft event ${createdEvent.id}`,
      );

      const updated = await client.callTool({
        name: "update_event",
        arguments: { eventId: createdEvent.id, description: "Smoke test description" },
      });

      const updatedEvent = z
        .object({ description: z.string().nullable() })
        .parse(updated.structuredContent);

      check(
        updatedEvent.description === "Smoke test description",
        `${registration}: tools/call update_event updates event description`,
      );

      const maxEventImage = createPngOfSize(4 * 1024 * 1024);

      const imageSet = await client.callTool({
        name: "set_event_image",
        arguments: {
          eventId: createdEvent.id,
          base64: Buffer.from(maxEventImage).toString("base64"),
        },
      });

      const eventWithImage = z
        .object({ imageUrl: z.string().min(1) })
        .parse(imageSet.structuredContent);

      check(
        eventWithImage.imageUrl.length > 0,
        `${registration}: tools/call set_event_image stores exact 4 MB base64 PNG`,
      );

      const imageFromUrl = await client.callTool({
        name: "set_event_image",
        arguments: {
          eventId: createdEvent.id,
          url: "https://code.visualstudio.com/assets/branding/code-stable.png",
        },
      });

      const eventWithUrlImage = z
        .object({ imageUrl: z.string().min(1) })
        .parse(imageFromUrl.structuredContent);

      check(
        eventWithUrlImage.imageUrl !== eventWithImage.imageUrl,
        `${registration}: tools/call set_event_image downloads and stores public HTTPS PNG via pinned Node fetcher`,
      );

      const ssrfBlocked = await client.callTool({
        name: "set_event_image",
        arguments: { eventId: createdEvent.id, url: "https://10.0.0.1/blocked.png" },
      });

      const ssrfText = z
        .array(z.object({ type: z.literal("text"), text: z.string() }))
        .min(1)
        .parse(ssrfBlocked.content)[0].text;

      check(
        ssrfBlocked.isError === true && ssrfText.includes("public address"),
        `${registration}: tools/call set_event_image rejects private IP URL via pinned Node fetcher`,
      );

      const imageRemoved = await client.callTool({
        name: "remove_event_image",
        arguments: { eventId: createdEvent.id },
      });

      const eventWithoutImage = z
        .object({ imageUrl: z.null() })
        .parse(imageRemoved.structuredContent);

      check(
        eventWithoutImage.imageUrl === null,
        `${registration}: tools/call remove_event_image clears event image`,
      );

      const deleted = await client.callTool({
        name: "delete_event",
        arguments: { eventId: createdEvent.id },
      });

      const deletedEvent = z.object({ deleting: z.literal(true) }).parse(deleted.structuredContent);

      check(deletedEvent.deleting, `${registration}: tools/call delete_event removes smoke event`);
    } else {
      const deniedWrite = await fetch(`${appUrl}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "create_event", arguments: { name: "Denied" } },
        }),
      });

      const scopeChallenge = deniedWrite.headers.get("www-authenticate") ?? "";

      check(
        deniedWrite.status === 403 &&
          scopeChallenge.includes('error="insufficient_scope"') &&
          scopeChallenge.includes('scope="manage"'),
        `${registration}: read-only token calling create_event gets 403 insufficient_scope`,
      );
    }

    const fetched = await client.callTool({
      name: "fetch",
      arguments: { type: "organization" },
    });

    const fetchedOrg = z
      .object({
        type: z.literal("organization"),
        item: z.object({ name: z.string() }),
      })
      .parse(fetched.structuredContent);

    check(
      fetchedOrg.item.name === expectedOrgName,
      `${registration}: tools/call fetch(organization) returns ${fetchedOrg.item.name}`,
    );

    const listedEvents = await client.callTool({
      name: "list_events",
      arguments: { limit: 5 },
    });

    const events = z
      .object({
        items: z.array(z.object({ id: z.string(), name: z.string() })),
        isDone: z.boolean(),
      })
      .parse(listedEvents.structuredContent);

    check(
      events.items.length > 0,
      `${registration}: tools/call list_events returns ${events.items.length} events`,
    );

    check(
      contentTypes.length > 0 && contentTypes.every((ct) => ct.includes("application/json")),
      `${registration}: /mcp replies use plain application/json`,
    );
  } finally {
    await client.close();
  }
}

async function main(): Promise<Result.Result<void, McpOauthCheckError>> {
  const [appUrl, email, password] = process.argv.slice(2);

  if (!appUrl || !email || !password) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "parseArgs",
        reason: "MissingArguments",
        message: "Usage: node scripts/mcp-oauth-check.ts <app url> <email> <password>",
      }),
    );
  }

  await checkMcpEndpointGuards(appUrl);

  const convexUrl = readEnvLocal("VITE_CONVEX_URL");

  if (Result.isFailure(convexUrl)) return Result.fail(convexUrl.failure);
  const cookie = await signIn(appUrl, email, password);

  if (Result.isFailure(cookie)) return Result.fail(cookie.failure);
  const session = await sessionJwt(appUrl, cookie.success);

  if (Result.isFailure(session)) return Result.fail(session.failure);
  const sessionIdentity = await identityFor(convexUrl.success, session.success);

  check(sessionIdentity.userId !== null, "the session JWT resolves a Huia user in Convex");

  for (const registration of ["dcr", "cimd"] as const) {
    const tokens = await connect(appUrl, cookie.success, registration);

    if (Result.isFailure(tokens)) return Result.fail(tokens.failure);
    const claims = jwtClaims(tokens.success.access_token);

    if (Result.isFailure(claims)) return Result.fail(claims.failure);

    check(
      claims.success.aud === `${appUrl}/mcp`,
      `${registration}: the access token audience is /mcp`,
    );

    check(
      claims.success.iss === `${appUrl}/api/auth`,
      `${registration}: the issuer is the auth server`,
    );

    const lifetime = claims.success.exp - claims.success.iat;

    check(lifetime === 900, `${registration}: the access token lasts 15 minutes`);

    const mcpIdentity = await identityFor(convexUrl.success, tokens.success.access_token);

    check(
      mcpIdentity.userId === sessionIdentity.userId &&
        mcpIdentity.orgName === sessionIdentity.orgName,
      `${registration}: organizations.get (a memberQuery) resolves the same person`,
    );

    check(
      (await audienceCheck(appUrl, tokens.success.access_token)) === 204,
      `${registration}: the MCP audience check accepts the access token`,
    );

    await checkMcpToolCalls(
      appUrl,
      tokens.success.access_token,
      sessionIdentity.orgName,
      registration,
    );

    const writer = new ConvexHttpClient(convexUrl.success);
    writer.setAuth(tokens.success.access_token);

    const outcome = await writeOutcome(writer, sessionIdentity.timeZone);

    if (Result.isFailure(outcome)) return Result.fail(outcome.failure);

    check(
      outcome.success === (SCOPES[registration].includes("manage") ? "allowed" : "refused"),
      `${registration}: a memberMutation is ${outcome.success} for scope "${SCOPES[registration]}"`,
    );

    const refreshed = await refresh(appUrl, tokens.success, claims.success.azp);

    if (Result.isFailure(refreshed)) return Result.fail(refreshed.failure);
  }

  check(
    (await audienceCheck(appUrl, session.success)) === 401,
    "the MCP audience check rejects the session JWT",
  );

  return Result.succeed(undefined);
}

const outcome = await main().catch(exitOnError);

if (Result.isFailure(outcome)) exitOnError(outcome.failure);
