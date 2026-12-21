import { Data, Result } from "effect";
import { MCP_SCOPES } from "@/shared/mcp";
import type { McpScope } from "@/shared/mcp";

/**
 * Parsed AI assistant connection request naming the client, the redirect host (falling back to the
 * URL scheme when hostless, or `null` when the redirect URI is absent or not a URL), and the
 * recognised MCP scopes it requests.
 */
export type ConsentRequest = {
  readonly clientId: string;
  readonly redirectHost: string | null;
  readonly scopes: readonly McpScope[];
};

function isMcpScope(scope: string): scope is McpScope {
  return MCP_SCOPES.some((known) => known === scope);
}

/** Expected failure when a consent request's redirect URI is not a URL. */
class RedirectUriError extends Data.TaggedError("RedirectUriError")<{
  readonly operation: "parseRedirectUri";
  readonly reason: "InvalidUrl";
  readonly message: string;
  readonly cause: unknown;
}> {}

function parseRedirectUri(url: string): Result.Result<URL, RedirectUriError> {
  try {
    return Result.succeed(new URL(url));
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause;

    return Result.fail(
      new RedirectUriError({
        operation: "parseRedirectUri",
        reason: "InvalidUrl",
        message: "The consent request's redirect URI is not a URL, so no host is shown.",
        cause,
      }),
    );
  }
}

function hostOf(url: string | null): string | null {
  if (!url) return null;

  const parsed = parseRedirectUri(url);

  if (Result.isFailure(parsed)) return null;

  return parsed.success.host || parsed.success.protocol.replace(/:$/, "") || null;
}

/**
 * Parses a signed consent query string into a `ConsentRequest`, returning `null` unless
 * `client_id`, `sig` and `ba_param` are present, and keeps only recognised MCP scopes.
 */
export function parseConsentRequest(search: string): ConsentRequest | null {
  const params = new URLSearchParams(search);
  const clientId = params.get("client_id");

  if (!clientId || !isSignedQuery(params)) return null;

  return {
    clientId,
    redirectHost: hostOf(params.get("redirect_uri")),
    scopes: (params.get("scope") ?? "").split(" ").filter(isMcpScope),
  };
}

function isSignedQuery(params: URLSearchParams): boolean {
  return params.has("sig") && params.has("ba_param");
}

/**
 * Reports whether a login query carries a signed AI assistant authorization request, so sign-in
 * can continue to consent instead of redirecting to the dashboard.
 */
export function continuesAuthorization(search: string): boolean {
  return isSignedQuery(new URLSearchParams(search));
}
