import { env } from "@/convex/_generated/server";
import { LOCAL_AUTH_CLIENT_ID } from "@/shared/local-auth";
import { isLocalDeployment } from "@/convex/lib/localMode";

// Unset env reads throw while auth.config.ts is evaluated: https://github.com/get-convex/convex-backend/issues/309
function readLocalOptional(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const isLocal = isLocalDeployment();

const localIssuer = isLocal ? readLocalOptional(() => env.LOCAL_AUTH_ISSUER) : undefined;

const authentikIssuer = localIssuer
  ? undefined
  : isLocal
    ? readLocalOptional(() => env.AUTHENTIK_ISSUER)
    : env.AUTHENTIK_ISSUER;

const issuer = localIssuer ?? authentikIssuer;

const applicationID = localIssuer
  ? LOCAL_AUTH_CLIENT_ID
  : isLocal
    ? readLocalOptional(() => env.AUTHENTIK_CLIENT_ID)
    : env.AUTHENTIK_CLIENT_ID;

export default {
  providers: issuer
    ? [
        {
          type: "customJwt",
          issuer,
          jwks: new URL(localIssuer ? "jwks" : "jwks/", issuer).toString(),
          algorithm: "RS256",
          applicationID,
        },
      ]
    : [],
};
