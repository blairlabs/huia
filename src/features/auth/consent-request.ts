import { MCP_SCOPES, type McpScope } from "@/shared/mcp";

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
  } catch {
    return null;
  }
}

export function parseConsentRequest(search: string): ConsentRequest | null {
  const params = new URLSearchParams(search);
  const clientId = params.get("client_id");

  if (!clientId || !params.has("sig")) return null;

  return {
    clientId,
    redirectHost: hostOf(params.get("redirect_uri")),
    scopes: (params.get("scope") ?? "").split(" ").filter(isMcpScope),
  };
}

export function continuesAuthorization(search: string): boolean {
  return new URLSearchParams(search).has("sig");
}
