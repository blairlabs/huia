import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import { betterAuth } from "better-auth/minimal";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { v } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";
import { env, internalAction } from "@/convex/_generated/server";
import { configuredJwks, createAuthConfig } from "@/convex/auth.config";
import { findAppUrl } from "@/convex/lib/appUrl";
import { publicQuery } from "@/convex/lib/functions";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { findOidcProvider, oidcDiscoveryUrl, type OidcProvider } from "@/convex/lib/oidc";
import {
  CLIENT_IPV6_SUBNET,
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
  const jwks = configuredJwks();
  const authConfig = createAuthConfig(jwks);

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
    advanced: {
      ipAddress: {
        ipAddressHeaders: [clientIpHeaderName(proxySecret)],
        ipv6Subnet: CLIENT_IPV6_SUBNET,
      },
    },
    plugins: [
      ...oidcPlugins(findOidcProvider()),
      convex({
        authConfig,
        jwks,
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

export const getLatestJwks = internalAction({
  args: {},
  handler: async (ctx) => await createAuth(ctx).api.getLatestJwks(),
});

export const rotateKeys = internalAction({
  args: {},
  handler: async (ctx) => await createAuth(ctx).api.rotateKeys(),
});

export const signInOptions = publicQuery({
  args: {},
  returns: v.object({ oidc: v.union(v.null(), v.object({ name: v.string() })) }),
  handler: () => {
    const provider = findOidcProvider();

    return { oidc: provider ? { name: provider.name } : null };
  },
});
