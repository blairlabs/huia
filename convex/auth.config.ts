/**
 * Convex trusts WorkOS AuthKit as the OIDC provider. `domain` is the AuthKit
 * issuer (its OIDC discovery doc lives at `${domain}/.well-known/...`) and
 * `applicationID` is the WorkOS client id used as the token audience.
 *
 * Both are configured as environment variables on the Convex deployment.
 */
export default {
  providers: [
    {
      domain: process.env.WORKOS_AUTHKIT_DOMAIN,
      applicationID: process.env.WORKOS_CLIENT_ID,
    },
  ],
};
