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

function hostOf(url: string | null): string | null {
  if (!url) return null;

  try {
    const parsed = new URL(url);

    return parsed.host || parsed.protocol.replace(/:$/, "") || null;
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause;

    return null;
  }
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
