import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import { betterAuth } from "better-auth/minimal";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { v } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";
import { env, query } from "@/convex/_generated/server";
import authConfig from "@/convex/auth.config";
import { findAppUrl } from "@/convex/lib/appUrl";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { findOidcProvider, oidcDiscoveryUrl, type OidcProvider } from "@/convex/lib/oidc";
import {
  clientIpHeaderName,
  MAX_PASSWORD_LENGTH,
  MIN_AUTH_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  OIDC_PROVIDER_ID,
} from "@/shared/auth";

export const authComponent = createClient<DataModel>(components.betterAuth);

function oidcPlugins(provider: OidcProvider | null) {
  if (!provider) return [];

  return [
    genericOAuth({
      config: [
        {
          providerId: OIDC_PROVIDER_ID,
          name: provider.name,
          discoveryUrl: oidcDiscoveryUrl(provider.issuer),
          requireIdTokenVerification: true,
          clientId: provider.clientId,
          clientSecret: provider.clientSecret,
          scopes: ["openid", "profile", "email"],
          pkce: true,
        },
      ],
    }),
  ];
}

function httpPictureUrl(image: string | null | undefined): string | undefined {
  return image?.startsWith("https://") || image?.startsWith("http://") ? image : undefined;
}

export function requireAuthSecret(
  name: "BETTER_AUTH_SECRET" | "AUTH_PROXY_SECRET",
  handlesRequests: boolean,
): string | undefined {
  const secret = env[name];
  const weak = !secret || secret.length < MIN_AUTH_SECRET_LENGTH;

  if (handlesRequests && weak && !isLocalDeployment()) {
    throw new Error(
      `Set ${name} on this Convex deployment to a random value of at least ${MIN_AUTH_SECRET_LENGTH} characters.`,
    );
  }

  return secret;
}

export function createAuth(ctx: GenericCtx<DataModel>) {
  const appUrl = findAppUrl();
  const handlesRequests = "runQuery" in ctx;
  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", handlesRequests);

  return betterAuth({
    baseURL: appUrl,
    secret: requireAuthSecret("BETTER_AUTH_SECRET", handlesRequests),
    trustedOrigins: appUrl ? [appUrl] : [],
    database: authComponent.adapter(ctx),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
    },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: [clientIpHeaderName(proxySecret)] } },
    plugins: [
      ...oidcPlugins(findOidcProvider()),
      convex({
        authConfig,
        jwt: {
          definePayload: ({ user }) => ({
            name: user.name,
            email: user.email,
            picture: httpPictureUrl(user.image),
          }),
        },
      }),
    ],
  });
}

// eslint-disable-next-line @convex-dev/require-access-control -- The sign-in page shows the identity provider button before anyone signs in.
export const signInOptions = query({
  args: {},
  returns: v.object({ oidc: v.union(v.null(), v.object({ name: v.string() })) }),
  handler: () => {
    const provider = findOidcProvider();

    return { oidc: provider ? { name: provider.name } : null };
  },
});
