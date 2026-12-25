import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import {
  createMcpHandler,
  isJsonContentType,
  isLegacyRequest,
  readRequestBody,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { JSONValue, McpRequestContext } from "@modelcontextprotocol/server";
import { Data, Effect, Match, Option, Result, Schema } from "effect";
import { api } from "@/convex/_generated/api";
import { createHttpMcpConvexCaller, mcpConvexEffect } from "@/features/mcp/mcp-convex-client";
import type {
  McpCallerContext,
  McpConvexCaller,
  McpConvexCallFailed,
  McpConvexFailure,
  McpConvexRejected,
} from "@/features/mcp/mcp-convex-client";
import { createMcpTokenBucketRateLimiter } from "@/features/mcp/mcp-rate-limit";
import type { McpRateLimiter } from "@/features/mcp/mcp-rate-limit";
import { mcpConvexFailureFields, mcpRequestFields } from "@/features/mcp/mcp-log-fields";
import {
  allHuiaMcpTools,
  createHuiaMcpServer,
  extractRequestedToolNames,
  findMissingScopeForToolCalls,
} from "@/features/mcp/mcp-server";
import type { AnyMcpToolDefinition, RunMcpEffect } from "@/features/mcp/mcp-tool-helpers";
import { writeServerLog } from "@/lib/server-log";
import {
  MCP_ASSISTANTS_OFF_MESSAGE,
  MCP_GRANT_REVOKED_MESSAGE,
  MCP_SCOPE_DENIED_MESSAGES,
  MCP_SCOPES,
  MCP_SENDER_CONSTRAINED_MESSAGE,
  mcpIssuerUrl,
  mcpProtectedResourceMetadataUrl,
  mcpResourceUrl,
} from "@/shared/mcp";
import type { McpScope } from "@/shared/mcp";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
import { parseJson } from "@/shared/json";

const MAX_MCP_REQUEST_BODY_BYTES = 6 * 1024 * 1024;

type VerifiedAccessToken = {
  readonly token: string;
  readonly subject: string;
};

type VerifyMcpRequestFactory = (
  onVerified: (request: Request, verified: VerifiedAccessToken) => Promise<Response>,
) => (request: Request) => Promise<Response>;

/**
 * Dependencies for building an MCP route handler; omitting `rateLimiter` uses the default token-bucket limiter, and `isAvailable` returning false turns non-POST, unverified 401/403, and rate-limited responses into 404 when AI assistants are off (verified requests rely on `callerContext`).
 */
export type McpHttpHandlerDependencies = {
  readonly appUrl: string;
  readonly isAvailable: () => Promise<boolean>;
  readonly createVerifiedHandler: VerifyMcpRequestFactory;
  readonly createCaller: (token: string) => McpConvexCaller;
  readonly rateLimiter?: McpRateLimiter;
  readonly extraTools?: readonly AnyMcpToolDefinition[];
};

type RequestDispatchContext = {
  readonly caller: McpCallerContext;
  readonly convex: McpConvexCaller;
};

const decodeTokenSubject = Schema.decodeUnknownOption(
  Schema.Struct({ sub: Schema.NonEmptyString }),
);

function jsonRpcError(
  status: number,
  code: number,
  message: string,
  headers?: HeadersInit,
): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("content-type", "application/json");

  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    }),
    { status, headers: responseHeaders },
  );
}

function bearerHeaderValue(params: readonly string[]): string {
  return `Bearer ${params.join(", ")}`;
}

function invalidTokenResponse(appUrl: string, description: string): Response {
  const metadataUrl = mcpProtectedResourceMetadataUrl(appUrl);
  const scopes = MCP_SCOPES.join(" ");

  return jsonRpcError(401, -32000, description, {
    "www-authenticate": bearerHeaderValue([
      'error="invalid_token"',
      `error_description="${description.replaceAll('"', "'")}"`,
      `resource_metadata="${metadataUrl}"`,
      `scope="${scopes}"`,
    ]),
  });
}

function insufficientScopeResponse(appUrl: string, scope: McpScope, description: string): Response {
  const metadataUrl = mcpProtectedResourceMetadataUrl(appUrl);

  return jsonRpcError(403, -32000, description, {
    "www-authenticate": bearerHeaderValue([
      'error="insufficient_scope"',
      `scope="${scope}"`,
      `resource_metadata="${metadataUrl}"`,
      `error_description="${description.replaceAll('"', "'")}"`,
    ]),
  });
}

function membershipDeniedResponse(appUrl: string, description: string): Response {
  const metadataUrl = mcpProtectedResourceMetadataUrl(appUrl);

  return jsonRpcError(403, -32000, description, {
    "www-authenticate": bearerHeaderValue([`resource_metadata="${metadataUrl}"`]),
  });
}

function extractBearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());

  return match?.[1] ?? "";
}

function isOriginAllowed(request: Request, appOrigin: string): boolean {
  const origin = request.headers.get("origin");

  if (origin === null) return true;

  return origin === appOrigin;
}

/** The MCP SDK could not read the request body stream. */
class McpRequestBodyUnreadable extends Data.TaggedError("McpRequestBodyUnreadable")<{
  readonly operation: "readRequestBody";
  readonly reason: "StreamFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** The MCP SDK rejected closing the server or transport of one legacy request. */
class McpCloseFailed extends Data.TaggedError("McpCloseFailed")<{
  readonly operation: "serveLegacyJson";
  readonly reason: "TransportClose" | "ServerClose";
  readonly message: string;
  readonly cause: unknown;
}> {}

function closeMcp(reason: McpCloseFailed["reason"], close: () => Promise<void>) {
  return Effect.tryPromise({
    try: close,
    catch: (cause) =>
      new McpCloseFailed({
        operation: "serveLegacyJson",
        reason,
        message: `The MCP SDK failed to close a legacy request (${reason})`,
        cause,
      }),
  });
}

function readMcpRequestBody(request: Request) {
  return Effect.tryPromise({
    try: async () => await readRequestBody(request, MAX_MCP_REQUEST_BODY_BYTES),
    catch: (cause) =>
      new McpRequestBodyUnreadable({
        operation: "readRequestBody",
        reason: "StreamFailed",
        message: "The MCP request body stream failed before it was fully read.",
        cause,
      }),
  });
}

function loadCallerContext(
  convex: McpConvexCaller,
): Effect.Effect<McpCallerContext, McpConvexFailure> {
  return mcpConvexEffect(async () => await convex.query(api.mcp.callerContext, {}));
}

function logCallerContextFailure(failure: McpConvexFailure, status: number): void {
  writeServerLog("error", "MCP caller context could not be loaded", {
    ...mcpRequestFields(status),
    ...mcpConvexFailureFields(failure),
  });
}

function callerContextUnavailableResponse(failure: McpConvexFailure): Response {
  const status = 503;

  logCallerContextFailure(failure, status);

  return jsonRpcError(status, -32000, "Huia is temporarily unavailable. Try again.");
}

function callerContextFaultResponse(failure: McpConvexFailure): Response {
  const status = 500;

  logCallerContextFailure(failure, status);

  return jsonRpcError(
    status,
    -32603,
    "Huia hit a problem on its server and couldn't handle this request. Report it to whoever runs this Huia site.",
  );
}

function callerContextCallFailedResponse(failed: McpConvexCallFailed): Response {
  switch (failed.reason) {
    case "Unavailable":
      return callerContextUnavailableResponse(failed);
    case "RequestFailed":
    case "UnreadableConvexError":
      return callerContextFaultResponse(failed);
    default:
      return casesHandled(failed.reason);
  }
}

function callerContextRejectedResponse(appUrl: string, rejected: McpConvexRejected): Response {
  const { message } = rejected;

  if (message === MCP_ASSISTANTS_OFF_MESSAGE) return new Response(null, { status: 404 });

  if (
    message === MCP_GRANT_REVOKED_MESSAGE ||
    message === MCP_SENDER_CONSTRAINED_MESSAGE ||
    message === "Not authenticated"
  ) {
    return invalidTokenResponse(appUrl, message);
  }

  if (message === MCP_SCOPE_DENIED_MESSAGES.read) {
    return insufficientScopeResponse(appUrl, "read", message);
  }

  if (message === "You do not have access to this organisation") {
    return membershipDeniedResponse(appUrl, message);
  }

  return callerContextFaultResponse(rejected);
}

function callerContextFailureResponse(appUrl: string, failure: McpConvexFailure): Response {
  return Match.valueTags(failure, {
    McpConvexRejected: (rejected) => callerContextRejectedResponse(appUrl, rejected),
    McpConvexCallFailed: callerContextCallFailedResponse,
  });
}

/**
 * Create a verifier factory that validates Better Auth MCP access tokens against the given JWKS and requires `read` scope (with `manage` also accepted), rejecting tokens without a subject.
 */
export function createBetterAuthMcpVerifier(options: {
  readonly appUrl: string;
  readonly jwksUrl: string;
}): VerifyMcpRequestFactory {
  return (onVerified) =>
    createMcpProtectedRequestHandler(
      {
        issuer: mcpIssuerUrl(options.appUrl),
        audience: mcpResourceUrl(options.appUrl),
        jwksUrl: options.jwksUrl,
        requiredScopes: ["read"],
        challengeScopes: [...MCP_SCOPES],
        isScopeSatisfied: (required, granted) => granted.has("manage") || granted.has(required),
        dpop: { signingAlgorithms: [] },
      },
      async (verifiedRequest, claims) => {
        const subject = decodeTokenSubject(claims);

        if (Option.isNone(subject)) {
          return invalidTokenResponse(
            options.appUrl,
            "Access token is missing subject. Sign in again to get a new access token.",
          );
        }

        return await onVerified(verifiedRequest, {
          token: extractBearerToken(verifiedRequest),
          subject: subject.value.sub,
        });
      },
    );
}

/** Serves one MCP request as an Effect program that answers with a `Response`; a defect rejects the request. */
export type McpRouteHandler = (request: Request) => Effect.Effect<Response>;

/**
 * Build the POST-only MCP route handler that enforces the app URL's Origin, verifies bearer tokens, rate-limits per subject, checks requested tool scopes, and serves both legacy JSON and modern requests.
 *
 * The handler captures the services of the runtime that builds it, and runs the verifier's and MCP SDK's `Promise` callbacks on them.
 */
export const createMcpRouteHandler = Effect.fnUntraced(function* (
  deps: McpHttpHandlerDependencies,
): Effect.fn.Return<McpRouteHandler> {
  const services = yield* Effect.context();
  const runEffect: RunMcpEffect = Effect.runPromiseWith(services);
  const rateLimiter = deps.rateLimiter ?? createMcpTokenBucketRateLimiter();
  const extraTools = deps.extraTools ?? [];
  const dispatchContexts = new WeakMap<Request, RequestDispatchContext>();
  const appOrigin = new URL(deps.appUrl).origin;
  const isAvailable = Effect.promise(async () => await deps.isAvailable());

  const serverFactory = ({ requestInfo }: McpRequestContext) => {
    const context = requestInfo ? dispatchContexts.get(requestInfo) : undefined;

    if (!context) shouldNeverHappen("MCP request context was not attached");

    return createHuiaMcpServer(context.caller, context.convex, runEffect, extraTools);
  };

  const modernHandler = createMcpHandler(serverFactory, {
    legacy: "reject",
    responseMode: "json",
    maxSubscriptions: 0,
    maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
  });

  const serveLegacyJson = (
    request: Request,
    context: RequestDispatchContext,
    parsedBody: JSONValue,
  ): Effect.Effect<Response> =>
    Effect.acquireUseRelease(
      Effect.promise(async () => {
        const server = createHuiaMcpServer(context.caller, context.convex, runEffect, extraTools);

        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
          maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
        });

        await server.connect(transport);

        return { server, transport };
      }),
      ({ transport }) =>
        Effect.promise(async () => await transport.handleRequest(request, { parsedBody })),
      ({ server, transport }) =>
        Effect.andThen(
          Effect.ignore(closeMcp("TransportClose", async () => await transport.close())),
          Effect.ignore(closeMcp("ServerClose", async () => await server.close())),
        ),
    );

  const serveModern = (
    request: Request,
    context: RequestDispatchContext,
    parsedBody: JSONValue,
  ): Effect.Effect<Response> =>
    Effect.sync(() => dispatchContexts.set(request, context)).pipe(
      Effect.andThen(
        Effect.promise(async () => await modernHandler.fetch(request, { parsedBody })),
      ),
      Effect.tap(({ status }) =>
        Effect.sync(() => {
          if (status >= 500) {
            writeServerLog(
              "error",
              "The MCP SDK could not serve a request",
              mcpRequestFields(status),
            );
          }
        }),
      ),
      Effect.ensuring(Effect.sync(() => dispatchContexts.delete(request))),
    );

  const serveVerified = Effect.fnUntraced(function* (
    request: Request,
    { token, subject }: VerifiedAccessToken,
  ) {
    const limit = rateLimiter.take(subject);

    if (!limit.allowed) {
      if (!(yield* isAvailable)) return new Response(null, { status: 404 });

      return jsonRpcError(429, -32000, "Too many requests. Try again later.", {
        "retry-after": String(limit.retryAfterSeconds),
      });
    }

    const convex = deps.createCaller(token);
    const loaded = yield* Effect.result(loadCallerContext(convex));

    if (Result.isFailure(loaded)) return callerContextFailureResponse(deps.appUrl, loaded.failure);

    const caller = loaded.success;

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return jsonRpcError(
        415,
        -32000,
        "Unsupported Media Type: Content-Type must be application/json. Set it and send the request again.",
      );
    }

    const rawBody = yield* Effect.result(readMcpRequestBody(request));

    if (Result.isFailure(rawBody)) {
      return jsonRpcError(
        400,
        -32700,
        "Parse error: the request body could not be read. Send the request again.",
      );
    }

    if (rawBody.success.tooLarge) {
      return jsonRpcError(
        413,
        -32000,
        `Request body too large. Send at most ${MAX_MCP_REQUEST_BODY_BYTES / 1024 / 1024} MB.`,
      );
    }

    const parsed = parseJson(rawBody.success.text);

    if (Result.isFailure(parsed)) {
      return jsonRpcError(
        400,
        -32700,
        "Parse error: the request body is not valid JSON. Fix the body and send it again.",
      );
    }

    const requestedTools = extractRequestedToolNames(parsed.success);

    const missingScope = findMissingScopeForToolCalls(
      requestedTools,
      caller,
      allHuiaMcpTools(caller, extraTools),
    );

    if (missingScope) {
      return insufficientScopeResponse(
        deps.appUrl,
        missingScope,
        MCP_SCOPE_DENIED_MESSAGES[missingScope],
      );
    }

    const context: RequestDispatchContext = { caller, convex };

    const legacy = yield* Effect.promise(
      async () =>
        await isLegacyRequest(request, parsed.success, {
          maxRequestBodySize: MAX_MCP_REQUEST_BODY_BYTES,
        }),
    );

    if (legacy) return yield* serveLegacyJson(request, context, parsed.success);

    return yield* serveModern(request, context, parsed.success);
  });

  const verifiedRequests = new WeakSet<Request>();

  const verifiedHandler = deps.createVerifiedHandler(async (request, verified) => {
    verifiedRequests.add(request);

    return await runEffect(serveVerified(request, verified));
  });

  return Effect.fnUntraced(function* (request: Request) {
    if (!isOriginAllowed(request, appOrigin)) {
      return jsonRpcError(
        403,
        -32000,
        "Origin not allowed. Connect through a supported MCP client instead.",
      );
    }

    if (request.method !== "POST") {
      if (!(yield* isAvailable)) return new Response(null, { status: 404 });

      return jsonRpcError(405, -32000, "Method not allowed. Send a POST request.", {
        allow: "POST",
      });
    }

    const response = yield* Effect.promise(async () => await verifiedHandler(request));

    if (
      !verifiedRequests.has(request) &&
      (response.status === 401 || response.status === 403) &&
      !(yield* isAvailable)
    ) {
      return new Response(null, { status: 404 });
    }

    return response;
  });
});

/**
 * Build the live MCP route handler wired to Convex HTTP callers, the Better Auth JWKS endpoint and the availability query.
 */
export function createLiveMcpRouteHandler(options: {
  readonly appUrl: string;
  readonly convexUrl: string;
  readonly convexSiteUrl: string;
}): Effect.Effect<McpRouteHandler> {
  const anonConvex = createHttpMcpConvexCaller(options.convexUrl);
  const jwksUrl = new URL("/api/auth/convex/jwks", options.convexSiteUrl).href;

  return createMcpRouteHandler({
    appUrl: options.appUrl,
    isAvailable: async () => await anonConvex.query(api.mcp.isAvailable, {}),
    createVerifiedHandler: createBetterAuthMcpVerifier({ appUrl: options.appUrl, jwksUrl }),
    createCaller: (token) => createHttpMcpConvexCaller(options.convexUrl, token),
  });
}

let cachedHandler: McpRouteHandler | undefined;

/**
 * Handle an MCP request through a module-cached live handler created from the first call's options, on the runtime that runs the first call.
 */
export const handleLiveMcpRequest = Effect.fnUntraced(function* (
  request: Request,
  options: {
    readonly appUrl: string;
    readonly convexUrl: string;
    readonly convexSiteUrl: string;
  },
) {
  cachedHandler ??= yield* createLiveMcpRouteHandler(options);

  return yield* cachedHandler(request);
});
