import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { Data, Effect, Match, Result } from "effect";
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
import { runServerRoute } from "@/lib/server-runtime";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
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

/** Failure returned when the Convex deployment behind an auth proxy route cannot be reached. */
class AuthProxyError extends Data.TaggedError("AuthProxyError")<{
  readonly operation: "proxyAuthRequest" | "proxyVerificationCodeRequest";
  readonly reason: "UpstreamUnreachable";
  readonly path: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

const convexSiteUrlSchema = z.url({
  protocol: /^https?$/u,
  hostname: /^(?!.*\.convex\.cloud$)/u,
});

function readServerEnv(name: string): string | undefined {
  const fromVite = z
    .string()
    .optional()
    .safeParse(import.meta.env[name]);

  return process.env[name] || fromVite.data;
}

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

type ConvexAuthProxy = ReturnType<typeof convexBetterAuthReactStart>;

let auth: ConvexAuthProxy | undefined;
let checkedMissingProxySecret = false;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const MISSING_PROXY_SECRET =
  "HUIA_AUTH_PROXY_SECRET is not set, so every visitor shares one sign-in rate limit and Convex refuses every verification code request. Set it to AUTH_PROXY_SECRET from Convex.";

const INVALID_PROXY_SECRET =
  "HUIA_AUTH_PROXY_SECRET has characters an HTTP header name cannot carry, so auth requests cannot be forwarded to Convex. Set it and AUTH_PROXY_SECRET on Convex to the same letters-and-digits value, such as the output of openssl rand -hex 32.";

const HEADER_NAME_TOKEN = /^[\w!#$%&'*+.^`|~-]+$/u;

const VERIFICATION_CODES_UNAVAILABLE =
  "Verification codes aren't available right now. Try again later.";

function servesPublicOrigin(): boolean {
  return !LOOPBACK_HOSTS.has(new URL(env.VITE_APP_URL).hostname);
}

function proxySecret(): string | undefined {
  const secret = readServerEnv("HUIA_AUTH_PROXY_SECRET");

  if (secret && !HEADER_NAME_TOKEN.test(secret)) shouldNeverHappen(INVALID_PROXY_SECRET);

  if (secret || checkedMissingProxySecret) return secret;

  checkedMissingProxySecret = true;

  if (servesPublicOrigin()) console.warn(MISSING_PROXY_SECRET);

  return secret;
}

function authProxy(): Result.Result<ConvexAuthProxy, ServerConfigError> {
  if (auth) return Result.succeed(auth);

  return Result.map(requireConvexSiteUrl(), (convexSiteUrl) => {
    auth = convexBetterAuthReactStart({ convexUrl: env.VITE_CONVEX_URL, convexSiteUrl });

    return auth;
  });
}

function sendUpstream(
  operation: AuthProxyError["operation"],
  request: Request,
  send: () => Promise<Response>,
): Effect.Effect<Response, AuthProxyError> {
  const { pathname } = new URL(request.url);

  return Effect.tryPromise({
    try: send,
    catch: (cause) =>
      new AuthProxyError({
        operation,
        reason: "UpstreamUnreachable",
        path: pathname,
        message: `The Convex deployment did not answer ${pathname}. Check VITE_CONVEX_SITE_URL and that the deployment is running.`,
        cause,
      }),
  });
}

/**
 * Proxies an auth request to Convex Better Auth at the app origin with the client IP from
 * `peerAddress` and converts navigation redirects.
 *
 * @returns The upstream response, or `503` when `VITE_CONVEX_SITE_URL` is invalid or Convex cannot be reached.
 * @throws Rejects when `HUIA_AUTH_PROXY_SECRET` cannot be part of a header name, or on another defect; TanStack Start answers with 500.
 */
export async function proxyAuthRequest(
  request: Request,
  peerAddress: string | undefined,
): Promise<Response> {
  return await runServerRoute(
    Effect.gen(function* () {
      const proxy = yield* Effect.fromResult(authProxy());
      const upstreamRequest = atAppOrigin(request, env.VITE_APP_URL, proxySecret(), peerAddress);

      const response = yield* sendUpstream(
        "proxyAuthRequest",
        request,
        async () => await proxy.handler(upstreamRequest),
      );

      return yield* Effect.promise(async () => await asNavigationRedirect(request, response));
    }),
    (error) =>
      Match.valueTags(error, {
        ServerConfigError: () => signInUnavailable(),
        AuthProxyError: () => signInUnavailable(),
      }),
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
      return Response.json({ message: "Verification code request is too large" }, { status: 413 });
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
 * @throws Rejects when `HUIA_AUTH_PROXY_SECRET` cannot be part of a header name, or on another defect; TanStack Start answers with 500.
 */
export async function proxyVerificationCodeRequest(
  request: Request,
  peerAddress: string | undefined,
): Promise<Response> {
  if (!isFromOrigin(request, env.VITE_APP_URL)) {
    return Response.json({ message: "Request from another site refused" }, { status: 403 });
  }

  const secret = proxySecret();

  if (!secret && servesPublicOrigin()) {
    console.error(MISSING_PROXY_SECRET);

    return Response.json({ message: VERIFICATION_CODES_UNAVAILABLE }, { status: 503 });
  }

  return await runServerRoute(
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
        request,
        async () => await fetch(forwarded),
      );

      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
      });
    }),
    (error) =>
      Match.valueTags(error, {
        RequestBodyError: refuseVerificationCodeBody,
        ServerConfigError: () =>
          Response.json({ message: VERIFICATION_CODES_UNAVAILABLE }, { status: 503 }),
        AuthProxyError: () =>
          Response.json({ message: VERIFICATION_CODES_UNAVAILABLE }, { status: 503 }),
      }),
  );
}
