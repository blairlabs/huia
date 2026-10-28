import { LOCAL_AUTH_CLIENT_ID } from "./lib/localAuth";
import { isLocalDeployment } from "./lib/localMode";

// While evaluating this file, the backend throws on any read of an unset
// environment variable (and `in`/`Object.keys` on process.env see nothing), so
// the only way to treat a variable as optional is to catch that read. Only a
// local backend may do so: a cloud deployment still fails the push when
// AUTHENTIK_ISSUER is missing.
function readLocalOptional(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const isLocal = isLocalDeployment();

// `pnpm dev` sets LOCAL_AUTH_ISSUER to the in-repo issuer it starts beside the
// Stripe emulator. `pnpm dev:real` uses the real Authentik issuer instead.
const localIssuer = isLocal ? readLocalOptional(() => process.env.LOCAL_AUTH_ISSUER) : undefined;

const authentikIssuer = localIssuer
  ? undefined
  : isLocal
    ? readLocalOptional(() => process.env.AUTHENTIK_ISSUER)
    : process.env.AUTHENTIK_ISSUER;

const issuer = localIssuer ?? authentikIssuer;

const applicationID = localIssuer
  ? LOCAL_AUTH_CLIENT_ID
  : isLocal
    ? readLocalOptional(() => process.env.AUTHENTIK_CLIENT_ID)
    : process.env.AUTHENTIK_CLIENT_ID;

export default {
  // A local backend with neither issuer runs with no provider, so public pages
  // load before an auth issuer is configured.
  providers: issuer
    ? [
        {
          type: "customJwt",
          issuer,
          // The local issuer serves its keys at `/jwks`; Authentik's provider
          // config exposes them under the issuer as `jwks/`.
          jwks: new URL(localIssuer ? "jwks" : "jwks/", issuer).toString(),
          algorithm: "RS256",
          applicationID,
        },
      ]
    : [],
};
