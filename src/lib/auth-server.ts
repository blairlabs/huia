import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { getRequestIP } from "@tanstack/react-start/server";
import { Data, Result } from "effect";
import { z } from "zod";
import {
  asNavigationRedirect,
  atAppOrigin,
  forwardWithClientIp,
  isFromOrigin,
  readCappedBody,
} from "@/lib/app-origin";
import { env } from "@/lib/env";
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

function requireServerEnv(name: string): string {
  const value = readServerEnv(name);

  if (!value) throw new Error(`${name} is not set`);

  return value;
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

let auth: ReturnType<typeof convexBetterAuthReactStart> | undefined;
let checkedMissingProxySecret = false;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const MISSING_PROXY_SECRET =
  "HUIA_AUTH_PROXY_SECRET is not set, so every visitor shares one sign-in rate limit and Convex refuses every verification code request. Set it to AUTH_PROXY_SECRET from Convex.";

function servesPublicOrigin(): boolean {
  return !LOOPBACK_HOSTS.has(new URL(env.VITE_APP_URL).hostname);
}

function proxySecret(): string | undefined {
  const secret = readServerEnv("HUIA_AUTH_PROXY_SECRET");

  if (secret || checkedMissingProxySecret) return secret;

  checkedMissingProxySecret = true;

  if (servesPublicOrigin()) console.warn(MISSING_PROXY_SECRET);

  return secret;
}

/** Proxies an auth request to Convex Better Auth at the app origin with resolved client IP and converts navigation redirects. */
export async function proxyAuthRequest(request: Request): Promise<Response> {
  auth ??= convexBetterAuthReactStart({
    convexUrl: env.VITE_CONVEX_URL,
    convexSiteUrl: requireServerEnv("VITE_CONVEX_SITE_URL"),
  });

  const response = await auth.handler(
    atAppOrigin(request, env.VITE_APP_URL, proxySecret(), getRequestIP()),
  );

  return await asNavigationRedirect(request, response);
}

/** Validates origin, proxy secret, and body size before forwarding a Public page Verification code request to Convex with the client IP. */
export async function proxyVerificationCodeRequest(request: Request): Promise<Response> {
  if (!isFromOrigin(request, env.VITE_APP_URL)) {
    return Response.json({ message: "Request from another site refused" }, { status: 403 });
  }

  const secret = proxySecret();

  if (!secret && servesPublicOrigin()) {
    console.error(MISSING_PROXY_SECRET);

    return Response.json(
      { message: "Verification codes aren't available right now. Try again later." },
      { status: 503 },
    );
  }

  const body = await readCappedBody(request, VERIFICATION_CODE_REQUEST_MAX_BYTES);

  if (body === null) {
    return Response.json({ message: "Verification code request is too large" }, { status: 413 });
  }

  const url = new URL(VERIFICATION_CODE_REQUEST_PATH, requireServerEnv("VITE_CONVEX_SITE_URL"));
  const forwarded = forwardWithClientIp(request, url.href, body, secret, getRequestIP());
  const upstream = await fetch(forwarded);

  const contentType = upstream.headers.get("content-type") ?? "application/json";

  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": contentType },
  });
}
