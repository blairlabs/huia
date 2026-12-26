import { getAuthConfigProvider } from "@convex-dev/better-auth/auth-config";
import type { AuthConfig, AuthProvider } from "convex/server";
import * as Result from "effect/Result";
import { env } from "@/convex/_generated/server";
import { appUrlFrom } from "@/convex/lib/appUrl";
import { parseStaticJwks } from "@/convex/lib/mcpSigningKeys";
import { shouldNeverHappen } from "@/shared/defects";
import { mcpIssuerUrl, mcpResourceUrl } from "@/shared/mcp";

/**
 * Reads an optional environment variable while Convex evaluates the auth config, or `undefined` when unset.
 *
 * The catch is the adapter for Convex's contract: reading an unset variable here throws, and the
 * push fails with `AuthConfigMissingEnvironmentVariable` (see `handlePushConfigError` in
 * `convex/dist/esm/cli/lib/config.js`). Catching it lets a fresh deployment push before `JWKS` or
 * `APP_URL` is set.
 */
function optionalAuthConfigEnv(name: "JWKS" | "APP_URL"): string | undefined {
  try {
    return env[name]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Read the trimmed `JWKS` environment variable for Better Auth config, or `undefined` when unset. */
export function configuredJwks(): string | undefined {
  return optionalAuthConfigEnv("JWKS");
}

function mcpAuthProvider(
  sessionProvider: ReturnType<typeof getAuthConfigProvider>,
  appUrl: string,
): AuthProvider {
  return {
    ...sessionProvider,
    issuer: mcpIssuerUrl(appUrl),
    applicationID: mcpResourceUrl(appUrl),
  };
}

/**
 * Build the Convex `AuthConfig` with the Better Auth session provider and, when `appUrl` is set, the MCP OAuth provider.
 *
 * @throws {Error} When `jwks` is set but is not the key array printed by `authKeys:getLatestJwks`; the message names `JWKS` and never includes its value.
 */
export function createAuthConfig(
  jwks: string | undefined = configuredJwks(),
  appUrl: string | undefined = appUrlFrom(optionalAuthConfigEnv("APP_URL")),
): AuthConfig {
  if (jwks) {
    Result.getOrElse(parseStaticJwks(jwks), (error) => shouldNeverHappen(error.message));
  }

  const sessionProvider = getAuthConfigProvider({ jwks });

  return {
    providers: appUrl
      ? [sessionProvider, mcpAuthProvider(sessionProvider, appUrl)]
      : [sessionProvider],
  };
}

/** Default Convex authentication configuration built from deployment environment variables. */
export default createAuthConfig();
