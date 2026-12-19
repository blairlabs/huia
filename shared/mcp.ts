import { v } from "convex/values";
import type { Validator } from "convex/values";

/** Auth handler mount path that also forms the path portion of the MCP token issuer. */
export const AUTH_BASE_PATH = "/api/auth";

/** Path of the protected MCP endpoint, used to build its OAuth resource identifier. */
export const MCP_PATH = "/mcp";

/** Huia's MCP permission scopes, excluding OAuth protocol scopes such as offline access. */
export const MCP_SCOPES = ["read", "manage"] as const;

/** Base OAuth discovery path to which the MCP resource path is appended for resource-specific metadata. */
export const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

/** Exact discovery paths forwarded to the auth handler, including both forms of protected resource metadata. */
export const MCP_DISCOVERY_PATHS = [
  `/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`,
  PROTECTED_RESOURCE_METADATA_PATH,
  `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`,
] as const;

/** Token claim holding issuance time in Unix milliseconds for comparison with the Connected app's grant time. */
export const MCP_ISSUED_AT_CLAIM = "huia_issued_at";

const OAUTH_CLIENT_PATHS = [`${AUTH_BASE_PATH}/oauth2/callback/`, `${AUTH_BASE_PATH}/oauth2/link`];

const MCP_SERVER_PATH_PREFIXES = [
  "/.well-known/",
  `${AUTH_BASE_PATH}/.well-known/`,
  `${AUTH_BASE_PATH}/oauth2/`,
  `${AUTH_BASE_PATH}/admin/oauth2/`,
];

/** Match path prefixes gated by the AI assistant setting, excluding SSO callbacks and account linking. */
export function isMcpServerPath(pathname: string): boolean {
  if (OAUTH_CLIENT_PATHS.some((prefix) => pathname.startsWith(prefix))) return false;

  return MCP_SERVER_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function trimTrailingSlashes(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

/** Build the MCP endpoint URL used as the access token audience, ignoring trailing slashes on the app URL. */
export function mcpResourceUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${MCP_PATH}`;
}

/** Build the resource-specific discovery URL advertised in MCP challenges, ignoring trailing slashes on the app URL. */
export function mcpProtectedResourceMetadataUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`;
}

/** Build the MCP token issuer URL at the auth mount, ignoring trailing slashes on the app URL. */
export function mcpIssuerUrl(appUrl: string): string {
  return `${trimTrailingSlashes(appUrl)}${AUTH_BASE_PATH}`;
}

/** A Connected app permission scope that limits access separately from the person's Membership role. */
export type McpScope = (typeof MCP_SCOPES)[number];

/** Validate one Huia scope in Convex, not a space-delimited OAuth scope claim. */
export const mcpScopeValidator = v.union(
  v.literal("read"),
  v.literal("manage"),
) satisfies Validator<McpScope, "required", string>;

/** Check a space-delimited scope string, treating manage as granting read as well. */
export function mcpScopeGrants(grantedScope: string, needed: McpScope): boolean {
  const granted = new Set(grantedScope.split(" "));

  return granted.has("manage") || granted.has(needed);
}

/** Return the scopes allowed by both the token and current consent, expanding manage to include read before intersecting. */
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

/** Treat AI assistants as enabled unless the Organisation explicitly disabled them. */
export function aiAssistantsAllowed(org: { allowAiAssistants?: boolean }): boolean {
  return org.allowAiAssistants !== false;
}

/** Shared denial copy for an Organisation that has disabled AI assistants. */
export const MCP_ASSISTANTS_OFF_MESSAGE = "This organisation doesn't allow AI assistants.";

/** Reconnect guidance for tokens with no active grant or issued before the current grant. */
export const MCP_GRANT_REVOKED_MESSAGE = "This app's access was revoked. Reconnect it to continue.";

/** Reconnect guidance when Huia rejects a token bound to a key it cannot verify. */
export const MCP_SENDER_CONSTRAINED_MESSAGE =
  "This app's access is bound to a key that Huia can't check. Reconnect it without DPoP.";

/** Sign-in guidance for operations that require a Huia session even if the Connected app has manage access. */
export const MCP_SESSION_ONLY_MESSAGE = "Sign in to Huia to do this. An AI assistant can't.";

/** Reconnect guidance keyed by the required scope missing from the token or current grant. */
export const MCP_SCOPE_DENIED_MESSAGES: Record<McpScope, string> = {
  read: "This app wasn't given access to read your organisation. Reconnect it and allow read access.",
  manage:
    "This app was only given read access. Reconnect it and allow manage access to make changes.",
};

/** Label a Connected app's access as read and manage if manage is present, or read otherwise. */
export function mcpScopeLabel(scopes: readonly string[]): string {
  return scopes.includes("manage") ? "read and manage" : "read";
}
