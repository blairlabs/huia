/// <reference types="node" />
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
import { Console, Data, Effect, FileSystem, Option, Result, Schema, Stdio } from "effect";
import { Argument, Command } from "effect/cli";
import { Cookies, FetchHttpClient, HttpBody, HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientError, HttpClientResponse } from "effect/http";
import { z } from "zod";
import { createPngOfSize } from "../shared/image-test-fixtures.ts";
import { parseJson } from "../shared/json.ts";
import type { JsonValue } from "../shared/json.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { ENV_LOCAL } from "./lib/convex.ts";
import { failWithErrno } from "./lib/errno.ts";

const CIMD_CLIENT_ID = "https://vscode.dev/oauth/client-metadata.json";

const CIMD_REDIRECT_URL = "http://127.0.0.1:33418/";

const DCR_REDIRECT_URL = "http://127.0.0.1:43123/callback";

type Registration = "dcr" | "cimd";

const SESSION_COOKIE = "better-auth.session_token";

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

/** Failure returned when a setup or I/O step of the OAuth check cannot complete, as opposed to a `FailedCheckError`. */
class McpOauthCheckError extends Data.TaggedError("McpOauthCheckError")<{
  readonly operation:
    | "checkMcpEndpointGuards"
    | "readEnvLocal"
    | "jwtClaims"
    | "signIn"
    | "sessionJwt"
    | "redirectTarget"
    | "consent"
    | "convexClientFor"
    | "identityFor"
    | "connect"
    | "refresh"
    | "audienceCheck"
    | "checkMcpToolCalls"
    | "writeOutcome";
  readonly reason:
    | "NoResponse"
    | "CallFailed"
    | "ReadFailed"
    | "MissingVariable"
    | "InvalidUrl"
    | "NotJwt"
    | "InvalidClaims"
    | "UnexpectedBody"
    | "UnexpectedResult"
    | "NoSessionCookie"
    | "WriteFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned by the first check that does not hold. */
class FailedCheckError extends Data.TaggedError("FailedCheckError")<{
  readonly operation: "check";
  readonly reason: "NotMet";
  readonly message: string;
}> {}

const check = Effect.fnUntraced(function* (condition: boolean, message: string) {
  if (!condition) {
    return yield* new FailedCheckError({
      operation: "check",
      reason: "NotMet",
      message: `FAILED: ${message}`,
    });
  }

  yield* Console.log(`ok - ${message}`);
});

/** Checks that `value` is set, returning it without `undefined`. */
const checkDefined = Effect.fnUntraced(function* <A>(value: A | undefined, message: string) {
  yield* check(value !== undefined, message);

  return yield* Effect.orDie(Effect.fromNullishOr(value));
});

function failNoResponse(operation: McpOauthCheckError["operation"]) {
  return (error: HttpClientError.HttpClientError) =>
    Effect.fail(
      new McpOauthCheckError({
        operation,
        reason: "NoResponse",
        message: `${operation} got no response: ${error.message}. Check that the app is running at the app URL.`,
        cause: error,
      }),
    );
}

const sendRequest = Effect.fnUntraced(function* (
  operation: McpOauthCheckError["operation"],
  request: HttpClientRequest.HttpClientRequest,
) {
  return yield* HttpClient.execute(request).pipe(
    Effect.catchTag("HttpClientError", failNoResponse(operation)),
  );
});

function rejectionMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Runs a client library's promise, failing with `step` and the library's own message when it rejects. */
function callLibrary<A>(
  operation: McpOauthCheckError["operation"],
  step: string,
  call: () => Promise<A>,
): Effect.Effect<A, McpOauthCheckError> {
  return Effect.tryPromise({
    try: call,
    catch: (cause) =>
      new McpOauthCheckError({
        operation,
        reason: "CallFailed",
        message: `${step} failed: ${rejectionMessage(cause)}`,
        cause,
      }),
  });
}

const readEnvLocal = Effect.fn("readEnvLocal")(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;

  const content = yield* fs.readFileString(ENV_LOCAL).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new McpOauthCheckError({
            operation: "readEnvLocal",
            reason: "ReadFailed",
            message: `${ENV_LOCAL} could not be read (${errorCode ?? "unknown error"}). Run pnpm dev once to create it.`,
            cause,
          }),
      ),
    ),
  );

  const line = content.split("\n").find((entry) => entry.startsWith(`${name}=`));

  if (!line) {
    return yield* new McpOauthCheckError({
      operation: "readEnvLocal",
      reason: "MissingVariable",
      message: `${name} is not in .env.local. Run pnpm dev once to set it.`,
    });
  }

  return line.slice(name.length + 1).trim();
});

const AccessTokenClaims = Schema.Struct({
  iss: Schema.String,
  aud: Schema.String,
  azp: Schema.String,
  iat: Schema.Finite,
  exp: Schema.Finite,
});

const decodeAccessTokenClaims = Schema.decodeUnknownResult(AccessTokenClaims);

const SessionTokenBody = Schema.Struct({ token: Schema.String });

const RedirectBody = Schema.Struct({
  redirect: Schema.optional(Schema.Boolean),
  url: Schema.optional(Schema.String),
});

const ConsentBody = Schema.Struct({
  url: Schema.Trim.check(
    Schema.makeFilter((url) => URL.canParse(url), { expected: "an absolute URL" }),
  ),
});

const RefreshedTokensBody = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.String,
});

function jwtClaims(
  token: string,
): Result.Result<typeof AccessTokenClaims.Type, McpOauthCheckError> {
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
  const claims = Result.flatMap(parsed, decodeAccessTokenClaims);

  if (Result.isFailure(claims)) {
    return Result.fail(
      new McpOauthCheckError({
        operation: "jwtClaims",
        reason: "InvalidClaims",
        message:
          "The access token payload is missing the iss, aud, azp, iat or exp claims. Check the authorization server's token claims.",
        cause: claims.failure,
      }),
    );
  }

  return Result.succeed(claims.success);
}

const readBody = Effect.fnUntraced(function* <T>(
  operation: McpOauthCheckError["operation"],
  response: HttpClientResponse.HttpClientResponse,
  schema: Schema.ConstraintDecoder<T>,
) {
  const text = yield* response.text.pipe(
    Effect.catchTag("HttpClientError", failNoResponse(operation)),
  );

  const body = Result.flatMap(parseJson(text), Schema.decodeUnknownResult(schema));

  if (Result.isFailure(body)) {
    return yield* new McpOauthCheckError({
      operation,
      reason: "UnexpectedBody",
      message: `${operation} got a response (${response.status}) that is not the expected JSON. Check the app's auth endpoints.`,
      cause: body.failure,
    });
  }

  return body.success;
});

function isOk({ status }: HttpClientResponse.HttpClientResponse): boolean {
  return status >= 200 && status < 300;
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

const signIn = Effect.fn("signIn")(function* (appUrl: string, email: string, password: string) {
  const response = yield* sendRequest(
    "signIn",
    HttpClientRequest.post(`${appUrl}/api/auth/sign-in/email`, {
      headers: { origin: appUrl },
      body: HttpBody.jsonUnsafe({ email, password }),
    }),
  );

  yield* check(isOk(response), `email and password sign-in returns ${response.status}`);

  const cookie = Cookies.get(response.cookies, SESSION_COOKIE);

  if (Option.isNone(cookie)) {
    return yield* new McpOauthCheckError({
      operation: "signIn",
      reason: "NoSessionCookie",
      message: "Sign-in set no session cookie. Check the email, password and app URL.",
    });
  }

  return `${SESSION_COOKIE}=${cookie.value.valueEncoded}`;
});

const sessionJwt = Effect.fn("sessionJwt")(function* (appUrl: string, cookie: string) {
  const response = yield* sendRequest(
    "sessionJwt",
    HttpClientRequest.get(`${appUrl}/api/auth/convex/token`, { headers: { cookie } }),
  );

  const { token } = yield* readBody("sessionJwt", response, SessionTokenBody);

  return token;
});

const redirectTarget = Effect.fn("redirectTarget")(function* (
  response: HttpClientResponse.HttpClientResponse,
) {
  if (response.status === 302) return response.headers.location;

  const { redirect, url } = yield* readBody("redirectTarget", response, RedirectBody);

  return redirect ? url : undefined;
});

const consent = Effect.fn("consent")(function* (
  appUrl: string,
  cookie: string,
  authorizationUrl: URL,
) {
  const authorize = yield* sendRequest(
    "consent",
    HttpClientRequest.get(authorizationUrl, { headers: { cookie } }),
  ).pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }));

  const consentLocation = (yield* redirectTarget(authorize)) ?? "";

  yield* check(
    consentLocation.startsWith("/consent?"),
    `authorize sends a signed-in person to the consent page`,
  );

  const oauthQuery = new URL(consentLocation, appUrl).search.slice(1);

  const accepted = yield* sendRequest(
    "consent",
    HttpClientRequest.post(`${appUrl}/api/auth/oauth2/consent`, {
      headers: { origin: appUrl, cookie },
      body: HttpBody.jsonUnsafe({ accept: true, oauth_query: oauthQuery }),
    }),
  );

  const { url } = yield* readBody("consent", accepted, ConsentBody);

  yield* check(isOk(accepted), "consent returns the client redirect");

  return new URL(url);
});

/** Builds a Convex client that calls functions as `token`'s holder, or fails when `convexUrl` is not a deployment URL. */
function convexClientFor(convexUrl: string, token: string) {
  return Effect.try({
    try: () => {
      const client = new ConvexHttpClient(convexUrl);
      client.setAuth(token);

      return client;
    },
    catch: (cause) =>
      new McpOauthCheckError({
        operation: "convexClientFor",
        reason: "InvalidUrl",
        message: `VITE_CONVEX_URL in .env.local cannot be used: ${rejectionMessage(cause)}`,
        cause,
      }),
  });
}

const identityFor = Effect.fn("identityFor")(function* (convexUrl: string, token: string) {
  const client = yield* convexClientFor(convexUrl, token);

  const user = yield* callLibrary("identityFor", "Convex query users:current", () =>
    client.query(currentUser, {}),
  );

  const org = yield* callLibrary("identityFor", "Convex query organizations:get", () =>
    client.query(currentOrganization, {}),
  );

  return { userId: user?._id ?? null, orgName: org.name, timeZone: org.timeZone };
});

const connect = Effect.fn("connect")(function* (
  appUrl: string,
  cookie: string,
  registration: Registration,
) {
  const serverUrl = `${appUrl}/mcp`;
  const provider = new MemoryProvider(registration);

  const started = yield* callLibrary("connect", `${registration}: discovery and registration`, () =>
    auth(provider, { serverUrl, scope: SCOPES[registration] }),
  );

  yield* check(
    started === "REDIRECT",
    `${registration}: discovery and registration lead to authorize`,
  );

  const client = provider.clientInformation();

  yield* check(
    registration === "cimd"
      ? client?.client_id === CIMD_CLIENT_ID
      : client?.client_id !== undefined && !client.client_id.startsWith("https://"),
    `${registration}: the client id is ${client?.client_id}`,
  );

  const authorizationUrl = yield* checkDefined(
    provider.authorizationUrl,
    `${registration}: the client is sent to authorize`,
  );

  const callback = yield* consent(appUrl, cookie, authorizationUrl);
  const code = callback.searchParams.get("code") ?? "";
  const iss = callback.searchParams.get("iss") ?? "";

  yield* check(
    code !== "" && iss !== "",
    `${registration}: the consent redirect carries code and iss (${callback.href})`,
  );

  const finished = yield* callLibrary("connect", `${registration}: the code exchange`, () =>
    auth(provider, { serverUrl, authorizationCode: code, iss }),
  );

  yield* check(finished === "AUTHORIZED", `${registration}: the code is exchanged for tokens`);

  return yield* checkDefined(provider.tokens(), `${registration}: the tokens were saved`);
});

const refresh = Effect.fn("refresh")(function* (
  appUrl: string,
  tokens: StoredOAuthTokens,
  clientId: string,
) {
  const response = yield* sendRequest(
    "refresh",
    HttpClientRequest.post(`${appUrl}/api/auth/oauth2/token`, {
      body: HttpBody.urlParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token ?? "",
        client_id: clientId,
        resource: `${appUrl}/mcp`,
      }),
    }),
  );

  yield* check(isOk(response), "the refresh token is accepted");

  const body = yield* readBody("refresh", response, RefreshedTokensBody);

  yield* check(body.refresh_token !== tokens.refresh_token, "the refresh token rotates");
});

const audienceCheck = Effect.fn("audienceCheck")(function* (appUrl: string, token: string) {
  const handler = createMcpProtectedRequestHandler(
    {
      issuer: `${appUrl}/api/auth`,
      audience: `${appUrl}/mcp`,
      jwksUrl: `${appUrl}/api/auth/jwks`,
    },
    () => new Response(null, { status: 204 }),
  );

  const response = yield* callLibrary("audienceCheck", "The MCP audience check", () =>
    handler(
      new Request(`${appUrl}/mcp`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      }),
    ),
  );

  return response.status;
});

/** Updates the time zone as the token's holder, telling a refusal for read-only access apart from any other failure. */
function writeOutcome(
  client: ConvexHttpClient,
  timeZone: string,
): Effect.Effect<"allowed" | "refused", McpOauthCheckError> {
  return Effect.tryPromise({
    try: () => client.mutation(updateTimeZone, { timeZone }),
    catch: (cause) =>
      new McpOauthCheckError({
        operation: "writeOutcome",
        reason: "WriteFailed",
        message: `The time zone update failed for a reason other than read-only access: ${rejectionMessage(cause)}`,
        cause,
      }),
  }).pipe(
    Effect.as("allowed" as const),
    Effect.catchIf(
      ({ cause }) => rejectionMessage(cause).includes(READ_ONLY_DENIAL),
      () => Effect.succeed("refused" as const),
    ),
  );
}

const checkMcpEndpointGuards = Effect.fn("checkMcpEndpointGuards")(function* (appUrl: string) {
  const ping = HttpBody.jsonUnsafe({ jsonrpc: "2.0", id: 1, method: "ping" });

  const getRes = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.get(`${appUrl}/mcp`),
  );

  yield* check(getRes.status === 405, `GET /mcp returns 405 (got ${getRes.status})`);

  const deleteRes = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.delete(`${appUrl}/mcp`),
  );

  yield* check(deleteRes.status === 405, `DELETE /mcp returns 405 (got ${deleteRes.status})`);

  const optionsRes = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.options(`${appUrl}/mcp`),
  );

  yield* check(optionsRes.status === 405, `OPTIONS /mcp returns 405 (got ${optionsRes.status})`);

  const sseRes = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.get(`${appUrl}/sse`),
  );

  yield* check(sseRes.status === 404, `GET /sse returns 404 (got ${sseRes.status})`);

  const badOrigin = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.post(`${appUrl}/mcp`, {
      headers: { origin: "https://evil.example" },
      body: ping,
    }),
  );

  yield* check(
    badOrigin.status === 403,
    `POST /mcp rejects foreign Origin with 403 (got ${badOrigin.status})`,
  );

  const unauth = yield* sendRequest(
    "checkMcpEndpointGuards",
    HttpClientRequest.post(`${appUrl}/mcp`, { body: ping }),
  );

  const wwwAuth = unauth.headers["www-authenticate"] ?? "";

  yield* check(
    unauth.status === 401 &&
      wwwAuth.includes(`${appUrl}/.well-known/oauth-protected-resource/mcp`) &&
      wwwAuth.includes("read") &&
      wwwAuth.includes("manage"),
    "unauthenticated POST /mcp returns 401 with WWW-Authenticate metadata URL and scopes",
  );
});

/** Calls an MCP tool and reads its result with `schema`, failing when the call rejects or the result has another shape. */
const callTool = Effect.fnUntraced(function* <T>(
  client: Client,
  name: string,
  args: Readonly<Record<string, JsonValue>>,
  schema: z.ZodType<T>,
) {
  const result = yield* callLibrary("checkMcpToolCalls", `tools/call ${name}`, () =>
    client.callTool({ name, arguments: args }),
  );

  const parsed = schema.safeParse(result);

  if (!parsed.success) {
    return yield* new McpOauthCheckError({
      operation: "checkMcpToolCalls",
      reason: "UnexpectedResult",
      message: `tools/call ${name} returned an unexpected result: ${parsed.error.message}`,
      cause: parsed.error,
    });
  }

  return parsed.data;
});

const checkMcpToolCalls = Effect.fn("checkMcpToolCalls")(function* (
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

  const client = yield* Effect.acquireRelease(
    Effect.sync(() => new Client({ name: "huia-e2e-mcp-client", version: "1.0.0" })),
    (opened) => Effect.promise(() => opened.close()),
  );

  yield* callLibrary("checkMcpToolCalls", `${registration}: connecting to /mcp`, () =>
    client.connect(transport),
  );

  const instructions = client.getInstructions() ?? "";

  yield* check(
    instructions.includes(expectedOrgName) && instructions.includes("NZD"),
    `${registration}: /mcp returns live server instructions for ${expectedOrgName}`,
  );

  const listed = yield* callLibrary("checkMcpToolCalls", "tools/list", () => client.listTools());
  const names = listed.tools.map((tool) => tool.name);

  yield* check(
    names.includes("fetch") &&
      names.includes("list_events") &&
      names.includes("list_audit_log_targets") &&
      names.includes("list_disputed_tickets") &&
      names.includes("search_door_list") &&
      names.length >= 15,
    `${registration}: tools/list exposes ${names.length} tools`,
  );

  const hasManage = SCOPES[registration].includes("manage");

  yield* check(
    names.includes("create_event") === hasManage &&
      names.includes("set_event_image") === hasManage &&
      names.includes("set_organization_icon") === hasManage &&
      names.includes("set_organization_logo") === hasManage,
    `${registration}: tools/list ${hasManage ? "includes" : "hides"} write and image tools for scope "${SCOPES[registration]}"`,
  );

  if (hasManage) {
    const { structuredContent: createdEvent } = yield* callTool(
      client,
      "create_event",
      { name: "MCP E2E Smoke Event" },
      z.object({ structuredContent: z.object({ id: z.string(), status: z.literal("draft") }) }),
    );

    yield* check(
      createdEvent.status === "draft",
      `${registration}: tools/call create_event creates draft event ${createdEvent.id}`,
    );

    const { structuredContent: updatedEvent } = yield* callTool(
      client,
      "update_event",
      { eventId: createdEvent.id, description: "Smoke test description" },
      z.object({ structuredContent: z.object({ description: z.string().nullable() }) }),
    );

    yield* check(
      updatedEvent.description === "Smoke test description",
      `${registration}: tools/call update_event updates event description`,
    );

    const maxEventImage = createPngOfSize(4 * 1024 * 1024);

    const { structuredContent: eventWithImage } = yield* callTool(
      client,
      "set_event_image",
      {
        eventId: createdEvent.id,
        base64: Buffer.from(maxEventImage).toString("base64"),
      },
      z.object({ structuredContent: z.object({ imageUrl: z.string().min(1) }) }),
    );

    yield* check(
      eventWithImage.imageUrl.length > 0,
      `${registration}: tools/call set_event_image stores exact 4 MB base64 PNG`,
    );

    const { structuredContent: eventWithUrlImage } = yield* callTool(
      client,
      "set_event_image",
      {
        eventId: createdEvent.id,
        url: "https://code.visualstudio.com/assets/branding/code-stable.png",
      },
      z.object({ structuredContent: z.object({ imageUrl: z.string().min(1) }) }),
    );

    yield* check(
      eventWithUrlImage.imageUrl !== eventWithImage.imageUrl,
      `${registration}: tools/call set_event_image downloads and stores public HTTPS PNG via pinned Node fetcher`,
    );

    const ssrfBlocked = yield* callTool(
      client,
      "set_event_image",
      { eventId: createdEvent.id, url: "https://10.0.0.1/blocked.png" },
      z.object({
        isError: z.boolean().optional(),
        content: z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1),
      }),
    );

    const [ssrfMessage] = ssrfBlocked.content;

    yield* check(
      ssrfBlocked.isError === true && ssrfMessage?.text.includes("public address") === true,
      `${registration}: tools/call set_event_image rejects private IP URL via pinned Node fetcher`,
    );

    const { structuredContent: eventWithoutImage } = yield* callTool(
      client,
      "remove_event_image",
      { eventId: createdEvent.id },
      z.object({ structuredContent: z.object({ imageUrl: z.null() }) }),
    );

    yield* check(
      eventWithoutImage.imageUrl === null,
      `${registration}: tools/call remove_event_image clears event image`,
    );

    const { structuredContent: deletedEvent } = yield* callTool(
      client,
      "delete_event",
      { eventId: createdEvent.id },
      z.object({ structuredContent: z.object({ deleting: z.literal(true) }) }),
    );

    yield* check(
      deletedEvent.deleting,
      `${registration}: tools/call delete_event removes smoke event`,
    );
  } else {
    const deniedWrite = yield* sendRequest(
      "checkMcpToolCalls",
      HttpClientRequest.post(`${appUrl}/mcp`, {
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${accessToken}`,
        },
        body: HttpBody.jsonUnsafe({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "create_event", arguments: { name: "Denied" } },
        }),
      }),
    );

    const scopeChallenge = deniedWrite.headers["www-authenticate"] ?? "";

    yield* check(
      deniedWrite.status === 403 &&
        scopeChallenge.includes('error="insufficient_scope"') &&
        scopeChallenge.includes('scope="manage"'),
      `${registration}: read-only token calling create_event gets 403 insufficient_scope`,
    );
  }

  const { structuredContent: fetchedOrg } = yield* callTool(
    client,
    "fetch",
    { type: "organization" },
    z.object({
      structuredContent: z.object({
        type: z.literal("organization"),
        item: z.object({ name: z.string() }),
      }),
    }),
  );

  yield* check(
    fetchedOrg.item.name === expectedOrgName,
    `${registration}: tools/call fetch(organization) returns ${fetchedOrg.item.name}`,
  );

  const { structuredContent: events } = yield* callTool(
    client,
    "list_events",
    { limit: 5 },
    z.object({
      structuredContent: z.object({
        items: z.array(z.object({ id: z.string(), name: z.string() })),
        isDone: z.boolean(),
      }),
    }),
  );

  yield* check(
    events.items.length > 0,
    `${registration}: tools/call list_events returns ${events.items.length} events`,
  );

  yield* check(
    contentTypes.length > 0 && contentTypes.every((ct) => ct.includes("application/json")),
    `${registration}: /mcp replies use plain application/json`,
  );
}, Effect.scoped);

const mcpOauthCheck = Command.make(
  "mcp-oauth-check",
  {
    appUrl: Argument.String("app-url").pipe(
      Argument.withSchema(Schema.NonEmptyString),
      Argument.withDescription("Origin of the running app, such as http://localhost:3000."),
    ),
    email: Argument.String("email").pipe(
      Argument.withSchema(Schema.NonEmptyString),
      Argument.withDescription("Email of an admin who signs in with a password."),
    ),
    password: Argument.String("password").pipe(
      Argument.withSchema(Schema.NonEmptyString),
      Argument.withDescription("Password of that admin."),
    ),
  },
  Effect.fn(function* ({ appUrl, email, password }) {
    yield* checkMcpEndpointGuards(appUrl);

    const convexUrl = yield* readEnvLocal("VITE_CONVEX_URL");
    const cookie = yield* signIn(appUrl, email, password);
    const session = yield* sessionJwt(appUrl, cookie);
    const sessionIdentity = yield* identityFor(convexUrl, session);

    yield* check(sessionIdentity.userId !== null, "the session JWT resolves a Huia user in Convex");

    for (const registration of ["dcr", "cimd"] as const) {
      const tokens = yield* connect(appUrl, cookie, registration);
      const claims = yield* Effect.fromResult(jwtClaims(tokens.access_token));

      yield* check(
        claims.aud === `${appUrl}/mcp`,
        `${registration}: the access token audience is /mcp`,
      );

      yield* check(
        claims.iss === `${appUrl}/api/auth`,
        `${registration}: the issuer is the auth server`,
      );

      yield* check(
        claims.exp - claims.iat === 900,
        `${registration}: the access token lasts 15 minutes`,
      );

      const mcpIdentity = yield* identityFor(convexUrl, tokens.access_token);

      yield* check(
        mcpIdentity.userId === sessionIdentity.userId &&
          mcpIdentity.orgName === sessionIdentity.orgName,
        `${registration}: organizations.get (a memberQuery) resolves the same person`,
      );

      yield* check(
        (yield* audienceCheck(appUrl, tokens.access_token)) === 204,
        `${registration}: the MCP audience check accepts the access token`,
      );

      yield* checkMcpToolCalls(appUrl, tokens.access_token, sessionIdentity.orgName, registration);

      const writer = yield* convexClientFor(convexUrl, tokens.access_token);
      const outcome = yield* writeOutcome(writer, sessionIdentity.timeZone);

      yield* check(
        outcome === (SCOPES[registration].includes("manage") ? "allowed" : "refused"),
        `${registration}: a memberMutation is ${outcome} for scope "${SCOPES[registration]}"`,
      );

      yield* refresh(appUrl, tokens, claims.azp);
    }

    yield* check(
      (yield* audienceCheck(appUrl, session)) === 401,
      "the MCP audience check rejects the session JWT",
    );
  }),
).pipe(
  Command.withDescription("Check MCP sign-in, scopes and tools end to end against a running app."),
);

/** Marks exactly three arguments as values, so a password that starts with a dash is not read (and printed) as unknown flags. */
function asArgumentValues(args: readonly string[]): readonly string[] {
  return args.length === 3 ? ["--", ...args] : args;
}

runScript(
  runCommandLine(mcpOauthCheck).pipe(
    Effect.updateService(Stdio.Stdio, (stdio) => ({
      ...stdio,
      args: Effect.map(stdio.args, asArgumentValues),
    })),
    Effect.catchTags({ McpOauthCheckError: exitWith(1), FailedCheckError: exitWith(1) }),
    Effect.provide(FetchHttpClient.layer),
  ),
);
