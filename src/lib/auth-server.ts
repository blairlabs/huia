import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { getSessionCookie } from "better-auth/cookies";
import { Cause, Data, Effect, Fiber, Match, Option, Redacted, Result, Schema } from "effect";
import { z } from "zod";
import {
  asNavigationRedirect,
  atAppOrigin,
  forwardWithClientIp,
  isFromOrigin,
  readCappedBody,
} from "@/lib/app-origin";
import type { RequestBodyError } from "@/lib/app-origin";
import { env } from "@/lib/env";
import type { HostedRequest } from "@/lib/hosted-request";
import {
  authProxySecret,
  MISSING_PROXY_SECRET,
  readServerEnv,
  servesPublicOrigin,
} from "@/lib/server-env";
import { convexRequestId, serverErrorFields, writeServerLog } from "@/lib/server-log";
import { runServerRoute } from "@/lib/server-runtime";
import type { RoutedRequest } from "@/lib/server-runtime";
import { casesHandled } from "@/shared/defects";
import { parseJson } from "@/shared/json";
import type { LogFields } from "@/shared/log-line";
import {
  VERIFICATION_CODE_REQUEST_MAX_BYTES,
  VERIFICATION_CODE_REQUEST_PATH,
} from "@/shared/verification-code";

/** Failure returned when `VITE_CONVEX_SITE_URL` is unset or is not a Convex site URL. */
export class ServerConfigError extends Data.TaggedError("ServerConfigError")<{
  readonly operation: "requireConvexSiteUrl";
  readonly reason: "Missing" | "InvalidUrl";
  readonly variable: "VITE_CONVEX_SITE_URL";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when the Convex deployment behind an auth proxy route cannot be reached, or answers a page's token request with neither a token nor a refusal. */
class AuthProxyError extends Data.TaggedError("AuthProxyError")<{
  readonly operation: "proxyAuthRequest" | "proxyVerificationCodeRequest" | "pageConvexToken";
  readonly reason: "UpstreamUnreachable" | "UnexpectedAnswer";
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

const convexSiteUrlSchema = z.url({
  protocol: /^https?$/u,
  hostname: /^(?!.*\.convex\.cloud$)/u,
});

/**
 * Reads `VITE_CONVEX_SITE_URL` from server or Vite environment variables.
 *
 * @returns The http or https site URL, or `ServerConfigError` when it is unset, not an http or https URL, or a `.convex.cloud` URL.
 */
export function requireConvexSiteUrl(): Result.Result<string, ServerConfigError> {
  const value = readServerEnv("VITE_CONVEX_SITE_URL");

  if (!value) {
    return Result.fail(
      new ServerConfigError({
        operation: "requireConvexSiteUrl",
        reason: "Missing",
        variable: "VITE_CONVEX_SITE_URL",
        message: "VITE_CONVEX_SITE_URL is not set. Set it to the Convex deployment's site URL.",
      }),
    );
  }

  const parsed = convexSiteUrlSchema.safeParse(value);

  if (parsed.success) return Result.succeed(parsed.data);

  return Result.fail(
    new ServerConfigError({
      operation: "requireConvexSiteUrl",
      reason: "InvalidUrl",
      variable: "VITE_CONVEX_SITE_URL",
      message:
        "VITE_CONVEX_SITE_URL is not an http or https Convex site URL. Set it to the deployment's site URL, not its .convex.cloud URL.",
      cause: parsed.error,
    }),
  );
}

/** Longest server error from Convex that is searched for its Request ID. */
const MAX_ERROR_ANSWER_BYTES = 64 * 1024;

/** Longest time the log line of a server error from Convex waits for the rest of that error. */
const ERROR_ANSWER_DEADLINE_MS = 1000;

type ConvexAuthProxy = ReturnType<typeof convexBetterAuthReactStart>;

let auth: ConvexAuthProxy | undefined;

function rawProxySecret(): string | undefined {
  return Option.getOrUndefined(Option.map(authProxySecret, Redacted.value));
}

function authProxy(): Result.Result<ConvexAuthProxy, ServerConfigError> {
  if (auth) return Result.succeed(auth);

  return Result.map(requireConvexSiteUrl(), (convexSiteUrl) => {
    auth = convexBetterAuthReactStart({ convexUrl: env.VITE_CONVEX_URL, convexSiteUrl });

    return auth;
  });
}

const decodeHttpActionFailure = Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }));

/**
 * Reads the Request ID from a copy of the answer Convex gives when an HTTP action throws. Any other
 * answer has none, and neither does one that is still incomplete at the deadline. The pipe lets the
 * copy be dropped without waiting for the answer it was copied from.
 */
async function failedActionRequestId(answerCopy: Response): Promise<string | undefined> {
  const piped = answerCopy.body?.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>(),
    { signal: AbortSignal.timeout(ERROR_ANSWER_DEADLINE_MS) },
  );

  const body = await readCappedBody({ body: piped ?? null }, MAX_ERROR_ANSWER_BYTES);
  const answer = decodeHttpActionFailure(Result.getOrNull(Result.flatMap(body, parseJson)));

  return Option.isSome(answer) ? convexRequestId(answer.value.code) : undefined;
}

/** Keeps the server running until `fiber` ends: Cloudflare stops what a request left running once its answer is sent. */
function finishAfterAnswer({ waitUntil }: HostedRequest, fiber: Fiber.Fiber<void>): void {
  waitUntil?.(Effect.runPromise(Fiber.await(fiber)));
}

/**
 * Sends a proxied request to Convex, logging a 5xx answer, which the caller passes on unchanged. The
 * log line is written in the background, so that reading its Request ID never holds up the answer.
 */
function sendUpstream(
  operation: AuthProxyError["operation"],
  { request, route }: RoutedRequest,
  send: () => Promise<Response>,
): Effect.Effect<Response, AuthProxyError> {
  return Effect.tryPromise({
    try: send,
    catch: (cause) =>
      new AuthProxyError({
        operation,
        reason: "UpstreamUnreachable",
        message:
          "The Convex deployment did not answer. Check VITE_CONVEX_SITE_URL and that the deployment is running.",
        cause,
      }),
  }).pipe(
    Effect.tap((response) => {
      if (response.status < 500) return Effect.void;

      const answerCopy = response.clone();

      return Effect.promise(async () => await failedActionRequestId(answerCopy)).pipe(
        Effect.flatMap((requestId) =>
          Effect.logError("Convex answered with a server error", {
            route,
            method: request.method,
            status: response.status,
            operation,
            convexRequestId: requestId,
          } satisfies LogFields),
        ),
        Effect.forkDetach,
        Effect.tap((fiber) =>
          Effect.sync(() => {
            finishAfterAnswer(request, fiber);
          }),
        ),
      );
    }),
  );
}

/**
 * Proxies an auth request to Convex Better Auth at the app origin with the client IP from
 * `peerAddress` and converts navigation redirects.
 *
 * @returns The upstream response, or `503` when `VITE_CONVEX_SITE_URL` is invalid or Convex cannot be reached.
 * @throws Rejects on a defect; TanStack Start answers with 500.
 */
export async function proxyAuthRequest(
  routed: RoutedRequest,
  peerAddress: string | undefined,
): Promise<Response> {
  const { request } = routed;

  return await runServerRoute(
    routed,
    Effect.gen(function* () {
      const proxy = yield* Effect.fromResult(authProxy());
      const upstreamRequest = atAppOrigin(request, env.VITE_APP_URL, rawProxySecret(), peerAddress);

      const response = yield* sendUpstream(
        "proxyAuthRequest",
        routed,
        async () => await proxy.handler(upstreamRequest),
      );

      return yield* Effect.promise(async () => await asNavigationRedirect(request, response));
    }),
    (error) =>
      Match.valueTags(error, {
        ServerConfigError: signInUnavailable,
        AuthProxyError: signInUnavailable,
      }),
  );
}

/** Better Auth endpoint that signs a Convex token for the session in the request's cookie, without extending the session. */
const CONVEX_TOKEN_PATH = "/api/auth/convex/token?disableRefresh=true";

/** Longest a page render waits for its Convex token before it renders without one. */
const PAGE_TOKEN_DEADLINE = "2 seconds";

const decodeTokenAnswer = Schema.decodeUnknownOption(Schema.Struct({ token: Schema.String }));

function pageTokenUnreachable(cause: unknown): AuthProxyError {
  return new AuthProxyError({
    operation: "pageConvexToken",
    reason: "UpstreamUnreachable",
    message:
      "Convex did not answer a page's token request. Check VITE_CONVEX_SITE_URL and that the deployment is running.",
    cause,
  });
}

/** Sends a page's token request to Convex. It succeeds with `undefined` when Convex refuses the session. */
const requestPageToken = Effect.fnUntraced(function* (proxy: ConvexAuthProxy, request: Request) {
  const response = yield* Effect.tryPromise({
    try: async () => await proxy.handler(request),
    catch: pageTokenUnreachable,
  });

  if (response.status === 401) return undefined;

  const body = yield* Effect.tryPromise({
    try: async () => await response.text(),
    catch: pageTokenUnreachable,
  });

  const answer = response.ok ? decodeTokenAnswer(Result.getOrNull(parseJson(body))) : Option.none();

  if (Option.isSome(answer)) return Redacted.make(answer.value.token);

  return yield* new AuthProxyError({
    operation: "pageConvexToken",
    reason: "UnexpectedAnswer",
    status: response.status,
    message: `Convex answered a page's token request with status ${response.status} and no token. Look for the failed request in the Convex logs.`,
  });
});

/**
 * Starts asking Convex for a Convex token for the session in `request`'s cookie, through the same
 * proxy as the browser's own token request, so a page can stream it to the browser and its Convex
 * client can authenticate without first asking for a session and a token. A request without a
 * session cookie never reaches Convex. The request asks Convex not to extend the session: the page
 * answer has gone out before the token arrives, so it could not carry a refreshed session cookie,
 * and the browser's own session request extends it as before.
 *
 * @returns `undefined` without a session cookie; otherwise a promise that never rejects: the token,
 * or `undefined` when Convex refuses the session or gives no token within two seconds, in which case
 * the browser fetches the token itself. A missing token is logged unless Convex refused the session.
 */
export function startPageConvexToken(
  request: Request,
  peerAddress: string | undefined,
): Promise<Redacted.Redacted | undefined> | undefined {
  if (!getSessionCookie(request.headers)) return undefined;

  const proxy = authProxy();

  if (Result.isFailure(proxy)) return undefined;

  const tokenRequest = new Request(new URL(CONVEX_TOKEN_PATH, request.url), {
    headers: request.headers,
  });

  const upstream = atAppOrigin(tokenRequest, env.VITE_APP_URL, rawProxySecret(), peerAddress);

  return Effect.runPromise(
    requestPageToken(proxy.success, upstream).pipe(
      Effect.timeout(PAGE_TOKEN_DEADLINE),
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          writeServerLog("warn", "Page rendered without a Convex token", {
            ...serverErrorFields(Cause.squash(cause)),
            operation: "pageConvexToken",
          });

          return undefined;
        }),
      ),
    ),
  );
}

function verificationCodesUnavailable(): Response {
  return Response.json(
    { message: "Verification codes aren't available right now. Try again later." },
    { status: 503 },
  );
}

function signInUnavailable(): Response {
  return Response.json(
    { message: "Sign-in isn't available right now. Try again later." },
    { status: 503 },
  );
}

function refuseVerificationCodeBody(error: RequestBodyError): Response {
  switch (error.reason) {
    case "TooLarge":
      return Response.json(
        {
          message: `Verification code request is too large. Send a body of at most ${VERIFICATION_CODE_REQUEST_MAX_BYTES / 1024} KB.`,
        },
        { status: 413 },
      );
    case "ReadFailed":
      return Response.json(
        { message: "Verification code request could not be read. Try again." },
        { status: 400 },
      );
    default:
      return casesHandled(error.reason);
  }
}

/**
 * Validates origin, proxy secret, and body size before forwarding a Public page Verification code
 * request to Convex with the client IP from `peerAddress`.
 *
 * @returns The upstream response; `403` for another site, `413` for an oversized body, `400` for an unreadable body, or `503` when the proxy secret or `VITE_CONVEX_SITE_URL` is missing or Convex cannot be reached.
 * @throws Rejects on a defect; TanStack Start answers with 500.
 */
export async function proxyVerificationCodeRequest(
  routed: RoutedRequest,
  peerAddress: string | undefined,
): Promise<Response> {
  const { request, route } = routed;

  if (!isFromOrigin(request, env.VITE_APP_URL)) {
    return Response.json(
      {
        message:
          "Request from another site refused. Open the official event link on the organisation's site, then request a code there.",
      },
      { status: 403 },
    );
  }

  const secret = rawProxySecret();

  if (!secret && servesPublicOrigin()) {
    writeServerLog("error", MISSING_PROXY_SECRET, { route, method: request.method, status: 503 });

    return verificationCodesUnavailable();
  }

  return await runServerRoute(
    routed,
    Effect.gen(function* () {
      const body = yield* Effect.fromResult(
        yield* Effect.promise(
          async () => await readCappedBody(request, VERIFICATION_CODE_REQUEST_MAX_BYTES),
        ),
      );

      const convexSiteUrl = yield* Effect.fromResult(requireConvexSiteUrl());
      const url = new URL(VERIFICATION_CODE_REQUEST_PATH, convexSiteUrl);
      const forwarded = forwardWithClientIp(request, url.href, body, secret, peerAddress);

      const upstream = yield* sendUpstream(
        "proxyVerificationCodeRequest",
        routed,
        async () => await fetch(forwarded),
      );

      if (upstream.status === 403) {
        yield* Effect.logError(
          "Convex refused a verification code request from this web server. Set HUIA_AUTH_PROXY_SECRET to the same value as AUTH_PROXY_SECRET on Convex.",
          { route, method: request.method, status: upstream.status } satisfies LogFields,
        );
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
      });
    }),
    (error) =>
      Match.valueTags(error, {
        RequestBodyError: refuseVerificationCodeBody,
        ServerConfigError: verificationCodesUnavailable,
        AuthProxyError: verificationCodesUnavailable,
      }),
  );
}
