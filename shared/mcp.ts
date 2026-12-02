export const AUTH_BASE_PATH = "/api/auth";

export const MCP_PATH = "/mcp";

export const MCP_SCOPES = ["read", "manage"] as const;

const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

export const MCP_DISCOVERY_PATHS = [
  `/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`,
  PROTECTED_RESOURCE_METADATA_PATH,
  `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`,
] as const;

export function mcpResourceUrl(appUrl: string): string {
  return `${appUrl}${MCP_PATH}`;
}

export function mcpIssuerUrl(appUrl: string): string {
  return `${appUrl}${AUTH_BASE_PATH}`;
}
