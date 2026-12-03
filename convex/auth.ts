import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { createClient, type GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import type { BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { jwt } from "better-auth/plugins/jwt";
import { v } from "convex/values";
import { z } from "zod";
import { components } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";
import { env, internalAction } from "@/convex/_generated/server";
import { configuredJwks, createAuthConfig } from "@/convex/auth.config";
import authSchema from "@/convex/betterAuth/schema";
import { findAppUrl } from "@/convex/lib/appUrl";
import { publicQuery } from "@/convex/lib/functions";
import { mcpSigningKeys } from "@/convex/lib/mcpSigningKeys";
import { isLocalDeployment } from "@/convex/lib/localMode";
import {
  actionClientMetadataTransport,
  createClientMetadataFetch,
} from "@/convex/lib/oauthClientMetadata";
import { findOidcProvider, oidcDiscoveryUrl, type OidcProvider } from "@/convex/lib/oidc";
import {
  CLIENT_IPV6_SUBNET,
  clientIpHeaderName,
  MAX_PASSWORD_LENGTH,
  MIN_AUTH_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  OIDC_PROVIDER_ID,
} from "@/shared/auth";
import { MCP_SCOPES, mcpIssuerUrl, mcpResourceUrl } from "@/shared/mcp";

export const authComponent = createClient<DataModel, typeof authSchema>(components.betterAuth, {
  local: { schema: authSchema },
});

const MCP_ACCESS_TOKEN_SECONDS = 15 * 60;

const MCP_REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

const SCHEMA_APP_URL = "http://localhost:3000";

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

function mcpPlugins(ctx: GenericCtx<DataModel>, appUrl: string, jwks: string | undefined) {
  return [
    jwt({
      disableSettingJwtHeader: true,
      jwt: { issuer: mcpIssuerUrl(appUrl) },
      jwks: { keyPairConfig: { alg: "RS256", modulusLength: 2048 } },
      adapter: mcpSigningKeys(jwks),
    }),
    mcp({
      resource: mcpResourceUrl(appUrl),
      loginPage: "/login",
      consentPage: "/consent",
      scopes: ["offline_access", ...MCP_SCOPES],
      advertisedMetadata: {
        token_endpoint_auth_methods_supported: [
          "none",
          "client_secret_basic",
          "client_secret_post",
        ],
      },
      accessTokenExpiresIn: MCP_ACCESS_TOKEN_SECONDS,
      refreshTokenExpiresIn: MCP_REFRESH_TOKEN_SECONDS,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
      clientRegistrationDefaultScopes: ["offline_access", ...MCP_SCOPES],
      grantTypes: ["authorization_code", "refresh_token"],
      dpop: { signingAlgorithms: [] },
    }),
    cimd({
      fetchClientMetadataResource: createClientMetadataFetch(actionClientMetadataTransport(ctx)),
      metadataProfile: "mcp-2026-07-28",
    }),
  ];
}

const unsupportedRegistration = z.union([
  z.object({ backchannel_logout_uri: z.string() }),
  z.object({ token_endpoint_auth_method: z.string().trim().pipe(z.literal("private_key_jwt")) }),
  z.object({ dpop_bound_access_tokens: z.literal(true) }),
]);

const refuseUnsupportedRegistration = createAuthMiddleware((ctx) => {
  const refused =
    ctx.path === "/oauth2/register" && unsupportedRegistration.safeParse(ctx.body).success;

  if (!refused) return Promise.resolve();

  return Promise.reject(
    new APIError("BAD_REQUEST", {
      error: "invalid_client_metadata",
      error_description: "Back-channel logout, private_key_jwt and DPoP aren't supported",
    }),
  );
});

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

function createAuthOptions(ctx: GenericCtx<DataModel>, mcpAppUrl: string | undefined) {
  const appUrl = findAppUrl();
  const handlesRequests = "runQuery" in ctx;
  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", handlesRequests);
  const jwks = configuredJwks();
  const authConfig = createAuthConfig(jwks);

  return {
    baseURL: appUrl,
    secret: requireAuthSecret("BETTER_AUTH_SECRET", handlesRequests),
    trustedOrigins: appUrl ? [appUrl] : [],
    database: authComponent.adapter(ctx),
    disabledPaths: ["/token", "/oauth2/create-client", "/oauth2/update-client"],
    hooks: { before: refuseUnsupportedRegistration },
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
      ...(mcpAppUrl ? mcpPlugins(ctx, mcpAppUrl, jwks) : []),
    ],
  } satisfies BetterAuthOptions;
}

export function createAuthSchemaOptions(ctx: GenericCtx<DataModel>) {
  return createAuthOptions(ctx, SCHEMA_APP_URL);
}

export function createAuth(ctx: GenericCtx<DataModel>) {
  return betterAuth(createAuthOptions(ctx, "runQuery" in ctx ? findAppUrl() : undefined));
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
