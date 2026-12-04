import { v, type Validator } from "convex/values";

export const AUTH_BASE_PATH = "/api/auth";

export const MCP_PATH = "/mcp";

export const MCP_SCOPES = ["read", "manage"] as const;

const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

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

export function mcpResourceUrl(appUrl: string): string {
  return `${appUrl}${MCP_PATH}`;
}

export function mcpIssuerUrl(appUrl: string): string {
  return `${appUrl}${AUTH_BASE_PATH}`;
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

export function aiAssistantsAllowed(org: { allowAiAssistants?: boolean }): boolean {
  return org.allowAiAssistants !== false;
}

export function mcpScopeLabel(scopes: readonly string[]): string {
  return scopes.includes("manage") ? "Read and manage" : "Read";
}
