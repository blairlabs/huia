import { getAuthConfigProvider } from "@convex-dev/better-auth/auth-config";
import type { AuthConfig } from "convex/server";
import { env } from "@/convex/_generated/server";

export function configuredJwks(): string | undefined {
  try {
    return env.JWKS?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function createAuthConfig(jwks: string | undefined = configuredJwks()): AuthConfig {
  return {
    providers: [getAuthConfigProvider({ jwks })],
  };
}

export default createAuthConfig();
