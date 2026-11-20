import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { LOCAL_AUTH_CLIENT_ID } from "@/shared/local-auth";

export type OidcProvider = {
  issuer: string;
  clientId: string;
  clientSecret: string | undefined;
  name: string;
};

const DEFAULT_OIDC_NAME = "Single sign-on";

export function findOidcProvider(): OidcProvider | null {
  if (isLocalDeployment() && env.LOCAL_AUTH_ISSUER) {
    return {
      issuer: env.LOCAL_AUTH_ISSUER,
      clientId: LOCAL_AUTH_CLIENT_ID,
      clientSecret: undefined,
      name: "Local sign-in",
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

export function oidcDiscoveryUrl(issuer: string): string {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  return new URL(".well-known/openid-configuration", base).toString();
}
