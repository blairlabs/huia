import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { LOCAL_AUTH_CLIENT_ID } from "@/shared/local-auth";

/** Environment variables that can hold the OIDC issuer URL. */
export type OidcIssuerEnvName = "LOCAL_AUTH_ISSUER" | "OIDC_ISSUER" | "AUTHENTIK_ISSUER";

/** Resolved OpenID Connect provider configuration used for user sign-in. */
export type OidcProvider = {
  issuer: string;
  /** The environment variable `issuer` was read from. */
  issuerEnvName: OidcIssuerEnvName;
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
      issuerEnvName: "LOCAL_AUTH_ISSUER",
      clientId: LOCAL_AUTH_CLIENT_ID,
      clientSecret: undefined,
      name: DEFAULT_OIDC_NAME,
    };
  }

  const issuerEnvName = env.OIDC_ISSUER ? "OIDC_ISSUER" : "AUTHENTIK_ISSUER";
  const issuer = env[issuerEnvName];
  const clientId = env.OIDC_CLIENT_ID || env.AUTHENTIK_CLIENT_ID;

  if (!issuer || !clientId) return null;

  return {
    issuer,
    issuerEnvName,
    clientId,
    clientSecret: env.OIDC_CLIENT_SECRET || undefined,
    name: env.OIDC_NAME || DEFAULT_OIDC_NAME,
  };
}

/** Failure returned when the configured OIDC issuer is not an absolute URL. */
export class OidcIssuerUrlError extends Data.TaggedError("OidcIssuerUrlError")<{
  readonly operation: "oidcDiscoveryUrl";
  readonly reason: "InvalidUrl";
  readonly envName: OidcIssuerEnvName;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Build the `.well-known/openid-configuration` discovery URL under the provider's issuer URL, normalising a missing trailing slash.
 *
 * @returns The discovery URL, or `OidcIssuerUrlError` naming the issuer's environment variable when the issuer is not an absolute URL.
 * @throws {unknown} Rethrows a non-`TypeError` failure from `new URL` as a defect.
 */
export function oidcDiscoveryUrl({
  issuer,
  issuerEnvName,
}: Pick<OidcProvider, "issuer" | "issuerEnvName">): Result.Result<string, OidcIssuerUrlError> {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  return Result.try({
    try: () => new URL(".well-known/openid-configuration", base).toString(),
    catch: (cause) => {
      if (!(cause instanceof TypeError)) throw cause;

      return new OidcIssuerUrlError({
        operation: "oidcDiscoveryUrl",
        reason: "InvalidUrl",
        envName: issuerEnvName,
        message: `${issuerEnvName} is not a valid URL. Set it to the identity provider's absolute issuer URL.`,
        cause,
      });
    },
  });
}
