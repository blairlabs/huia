import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { LOCAL_AUTH_CLIENT_ID } from "@/shared/local-auth";

/** Resolved OpenID Connect provider configuration used for user sign-in. */
export type OidcProvider = {
  issuer: string;
  clientId: string;
  clientSecret: string | undefined;
  name: string;
};

const DEFAULT_OIDC_NAME = "SSO";

/** Resolve the configured OIDC provider, preferring local auth in local deployments, then `OIDC_*` over `AUTHENTIK_*` env vars, or `null` when incomplete. */
export function findOidcProvider(): OidcProvider | null {
  if (isLocalDeployment() && env.LOCAL_AUTH_ISSUER) {
    return {
      issuer: env.LOCAL_AUTH_ISSUER,
      clientId: LOCAL_AUTH_CLIENT_ID,
      clientSecret: undefined,
      name: DEFAULT_OIDC_NAME,
    };
  }

  const issuer = env.OIDC_ISSUER || env.AUTHENTIK_ISSUER;
  const clientId = env.OIDC_CLIENT_ID || env.AUTHENTIK_CLIENT_ID;

  if (!issuer || !clientId) return null;

  return {
    issuer,
    clientId,
    clientSecret: env.OIDC_CLIENT_SECRET || undefined,
    name: env.OIDC_NAME || DEFAULT_OIDC_NAME,
  };
}

/** Build the `.well-known/openid-configuration` discovery URL for an OIDC issuer URL, normalising a missing trailing slash. */
export function oidcDiscoveryUrl(issuer: string): string {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  return new URL(".well-known/openid-configuration", base).toString();
}
