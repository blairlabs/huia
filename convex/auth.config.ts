import { isLocalDeployment } from "./lib/localMode";

// While evaluating this file, the backend throws on any read of an unset
// environment variable (and `in`/`Object.keys` on process.env see nothing), so
// the only way to treat a variable as optional is to catch that read. Only a
// local backend may do so: on a cloud deployment a missing issuer still fails
// the push, and the emulator URL is never read.
function readLocalOptional(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

const isLocal = isLocalDeployment();
const issuer = isLocal
  ? readLocalOptional(() => process.env.WORKOS_JWT_ISSUER)
  : process.env.WORKOS_JWT_ISSUER;
const issuerClientId = issuer?.split("/").pop();
// `pnpm dev` points a local backend at WorkOS Emulate (scripts/lib/workosEmulator.ts).
const jwksOrigin =
  (isLocal ? readLocalOptional(() => process.env.WORKOS_EMULATOR_URL) : undefined) ??
  "https://api.workos.com";

export default {
  // A local backend without an issuer runs with no auth provider, so public
  // pages work before an auth emulator is configured.
  providers: issuer
    ? [
        {
          type: "customJwt",
          issuer,
          jwks: `${jwksOrigin}/sso/jwks/${issuerClientId}`,
          algorithm: "RS256",
        },
      ]
    : [],
};
