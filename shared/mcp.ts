import { v, type Validator } from "convex/values";

export const AUTH_BASE_PATH = "/api/auth";

export const MCP_PATH = "/mcp";

export const MCP_SCOPES = ["read", "manage"] as const;

export const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

export const MCP_DISCOVERY_PATHS = [
  `/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`,
  PROTECTED_RESOURCE_METADATA_PATH,
  `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`,
] as const;

export const MCP_ISSUED_AT_CLAIM = "huia_issued_at";

const OAUTH_CLIENT_PATHS = [`${AUTH_BASE_PATH}/oauth2/callback/`, `${AUTH_BASE_PATH}/oauth2/link`];

const MCP_SERVER_PATH_PREFIXES = [
  "/.well-known/",
  `${AUTH_BASE_PATH}/.well-known/`,
  `${AUTH_BASE_PATH}/oauth2/`,
  `${AUTH_BASE_PATH}/admin/oauth2/`,
];

export function isMcpServerPath(pathname: string): boolean {
  if (OAUTH_CLIENT_PATHS.some((prefix) => pathname.startsWith(prefix))) return false;

  return MCP_SERVER_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function trimTrailingSlashes(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

export function mcpResourceUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${MCP_PATH}`;
}

export function mcpProtectedResourceMetadataUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`;
}

export function mcpIssuerUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${AUTH_BASE_PATH}`;
}

export type McpScope = (typeof MCP_SCOPES)[number];

export const mcpScopeValidator = v.union(
  v.literal("read"),
  v.literal("manage"),
) satisfies Validator<McpScope, "required", string>;

export function mcpScopeGrants(grantedScope: string, needed: McpScope): boolean {
  const granted = new Set(grantedScope.split(" "));

  return granted.has("manage") || granted.has(needed);
}

export function effectiveMcpScopes(
  tokenScope: string,
  consentScopes: readonly string[],
): McpScope[] {
  const consentScope = consentScopes.join(" ");

  if (mcpScopeGrants(tokenScope, "manage") && mcpScopeGrants(consentScope, "manage")) {
    return ["read", "manage"];
  }

  if (mcpScopeGrants(tokenScope, "read") && mcpScopeGrants(consentScope, "read")) {
    return ["read"];
  }

  return [];
}

export function aiAssistantsAllowed(org: { allowAiAssistants?: boolean }): boolean {
  return org.allowAiAssistants !== false;
}

export const MCP_ASSISTANTS_OFF_MESSAGE = "This organisation doesn't allow AI assistants.";

export const MCP_GRANT_REVOKED_MESSAGE = "This app's access was revoked. Reconnect it to continue.";

export const MCP_SENDER_CONSTRAINED_MESSAGE =
  "This app's access is bound to a key that Huia can't check. Reconnect it without DPoP.";

export const MCP_SESSION_ONLY_MESSAGE = "Sign in to Huia to do this. An AI assistant can't.";

export const MCP_SCOPE_DENIED_MESSAGES: Record<McpScope, string> = {
  read: "This app wasn't given access to read your organisation. Reconnect it and allow read access.",
  manage:
    "This app was only given read access. Reconnect it and allow manage access to make changes.",
};

export function mcpScopeLabel(scopes: readonly string[]): string {
  return scopes.includes("manage") ? "read and manage" : "read";
}
