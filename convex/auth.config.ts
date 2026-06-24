/**
 * Convex validates WorkOS AuthKit access tokens as a custom JWT.
 *
 * AuthKit access tokens are issued by WorkOS user management — their `iss` is
 * `https://api.workos.com/user_management/<issuer_client_id>` (NOT the
 * authkit.app domain) and they carry no `aud` claim, so an OIDC provider can't
 * match them. A custom JWT provider matches on issuer + JWKS only.
 *
 * `WORKOS_JWT_ISSUER` is the full issuer URL from the access token's `iss`
 * claim, set as an environment variable on the Convex deployment. The matching
 * JWKS lives at `https://api.workos.com/sso/jwks/<issuer_client_id>`.
 */
const issuer = process.env.WORKOS_JWT_ISSUER;
const issuerClientId = issuer?.split("/").pop();

export default {
  providers: [
    {
      type: "customJwt",
      issuer,
      jwks: `https://api.workos.com/sso/jwks/${issuerClientId}`,
      algorithm: "RS256",
    },
  ],
};
