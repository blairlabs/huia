import { getAuthConfigProvider } from "@convex-dev/better-auth/auth-config";
import type { AuthConfig, AuthProvider } from "convex/server";
import { env } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { mcpIssuerUrl, mcpResourceUrl } from "@/shared/mcp";

export function configuredJwks(): string | undefined {
  try {
    return env.JWKS?.trim() || undefined;
  } catch {
    return undefined;
  }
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

export function createAuthConfig(
  jwks: string | undefined = configuredJwks(),
  appUrl: string | undefined = findAppUrl(),
): AuthConfig {
  const sessionProvider = getAuthConfigProvider({ jwks });

  return {
    providers: appUrl
      ? [sessionProvider, mcpAuthProvider(sessionProvider, appUrl)]
      : [sessionProvider],
  };
}

export default createAuthConfig();
