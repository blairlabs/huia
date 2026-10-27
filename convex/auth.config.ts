import { isLocalDeployment } from "./lib/localMode";

// While evaluating this file, the backend throws on any read of an unset
// environment variable (and `in`/`Object.keys` on process.env see nothing), so
// the only way to treat a variable as optional is to catch that read. Only a
// local backend may do so: on a cloud deployment a missing issuer still fails
// the push.
function readIssuer(): string | undefined {
  if (!isLocalDeployment()) return process.env.WORKOS_JWT_ISSUER;
  try {
    return process.env.WORKOS_JWT_ISSUER;
  } catch {
    return undefined;
  }
}

const issuer = readIssuer();
const issuerClientId = issuer?.split("/").pop();

export default {
  // A local backend without an issuer runs with no auth provider, so public
  // pages work before an auth emulator is configured.
  providers: issuer
    ? [
        {
          type: "customJwt",
          issuer,
          jwks: `https://api.workos.com/sso/jwks/${issuerClientId}`,
          algorithm: "RS256",
        },
      ]
    : [],
};
