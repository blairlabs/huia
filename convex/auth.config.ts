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

function readAuthentik(read: () => string | undefined): string | undefined {
  return isLocal ? readLocalOptional(read) : read();
}

const issuer = localIssuer ?? readAuthentik(() => env.AUTHENTIK_ISSUER);

const applicationID = localIssuer
  ? LOCAL_AUTH_CLIENT_ID
  : readAuthentik(() => env.AUTHENTIK_CLIENT_ID);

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
