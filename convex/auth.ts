import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { createClient } from "@convex-dev/better-auth";
import type { AuthFunctions, GenericCtx } from "@convex-dev/better-auth";
import { convex } from "@convex-dev/better-auth/plugins";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { jwt } from "better-auth/plugins/jwt";
import { v } from "convex/values";
import { Result } from "effect";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";
import { env, internalAction } from "@/convex/_generated/server";
import { configuredJwks, createAuthConfig } from "@/convex/auth.config";
import authSchema from "@/convex/betterAuth/schema";
import { findAppUrl } from "@/convex/lib/appUrl";
import { publicQuery } from "@/convex/lib/functions";
import { mcpSigningKeys } from "@/convex/lib/mcpSigningKeys";
import { authorizationCodeOwner } from "@/convex/lib/oauthAuthorizationCodes";
import {
  refuseGrantsRevokedDuringIssue,
  requireConsentForGrantRecord,
} from "@/convex/lib/oauthGrantIssuance";
import { isLocalDeployment } from "@/convex/lib/localMode";
import {
  actionClientMetadataTransport,
  createClientMetadataFetch,
} from "@/convex/lib/oauthClientMetadata";
import { findOidcProvider, oidcDiscoveryUrl } from "@/convex/lib/oidc";
import type { OidcProvider } from "@/convex/lib/oidc";
import {
  CLIENT_IPV6_SUBNET,
  clientIpHeaderName,
  MAX_PASSWORD_LENGTH,
  MIN_AUTH_SECRET_LENGTH,
  MIN_PASSWORD_LENGTH,
  OIDC_PROVIDER_ID,
} from "@/shared/auth";
import {
  MCP_ISSUED_AT_CLAIM,
  MCP_SCOPES,
  isMcpServerPath,
  mcpIssuerUrl,
  mcpResourceUrl,
} from "@/shared/mcp";
import { shouldNeverHappen } from "@/shared/defects";

const authFunctions: AuthFunctions = { onCreate: internal.auth.onCreate };

/**
 * Better Auth Convex component client configured with Huia's local auth schema.
 *
 * Its create triggers refuse a pending authorization code or refresh token once the person's consent for that
 * Connected app is gone, so a revocation committing mid-request can't leave a credential behind.
 */
export const authComponent = createClient<DataModel, typeof authSchema>(components.betterAuth, {
  local: { schema: authSchema },
  authFunctions,
  triggers: {
    oauthRefreshToken: {
      onCreate: async (ctx, doc) => {
        await requireConsentForGrantRecord(ctx, { userId: doc.userId, clientId: doc.clientId });
      },
    },
    verification: {
      onCreate: async (ctx, doc) => {
        const owner = authorizationCodeOwner(doc.value);

        if (owner) await requireConsentForGrantRecord(ctx, owner);
      },
    },
  },
});

export const {
  /** Internal mutation the Better Auth component calls after an insert to run `authComponent`'s create triggers. */
  onCreate,
} = authComponent.triggersApi();

const MCP_ACCESS_TOKEN_SECONDS = 15 * 60;

const MCP_REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

const MCP_REGISTRATIONS_PER_HOUR = 20;

type McpRegistration = { dynamic: boolean; metadataDocuments: boolean };

const mcpSwitch = z.enum(["on", "off"]).optional();

function readMcpSwitch(name: "MCP_DCR" | "MCP_CIMD"): boolean {
  const parsed = mcpSwitch.safeParse(env[name]?.trim() || undefined);

  if (!parsed.success) {
    console.error(
      `Ignoring invalid ${name} setting; set ${name} to "on" or "off", or leave it unset.`,
    );

    return false;
  }

  return parsed.data !== "off";
}

/** Read MCP client registration switches (`MCP_DCR` and `MCP_CIMD`), enabling each unless explicitly `"off"` or invalid. */
export function configuredMcpRegistration(): McpRegistration {
  return { dynamic: readMcpSwitch("MCP_DCR"), metadataDocuments: readMcpSwitch("MCP_CIMD") };
}

const SCHEMA_APP_URL = "http://localhost:3000";

function oidcPlugins(provider: OidcProvider | null) {
  if (!provider) return [];

  return [
    genericOAuth({
      config: [
        {
          providerId: OIDC_PROVIDER_ID,
          name: provider.name,
          discoveryUrl: Result.getOrElse(oidcDiscoveryUrl(provider), (error) =>
            shouldNeverHappen(error.message),
          ),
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

function aiAssistantsGate(ctx: GenericCtx<DataModel>) {
  return {
    id: "huia-ai-assistants-gate",
    onRequest: async (request: Request) => {
      if (!isMcpServerPath(new URL(request.url).pathname) || !("runQuery" in ctx)) return;

      if (await ctx.runQuery(internal.oauthGrants.assistantsAllowed, {})) return;

      return { response: new Response(null, { status: 404 }) };
    },
  } satisfies BetterAuthPlugin;
}

function mcpPlugins(
  ctx: GenericCtx<DataModel>,
  appUrl: string,
  jwks: string | undefined,
  registration: McpRegistration,
) {
  return [
    aiAssistantsGate(ctx),
    jwt({
      disableSettingJwtHeader: true,
      jwt: { issuer: mcpIssuerUrl(appUrl) },
      jwks: { keyPairConfig: { alg: "RS256", modulusLength: 2048 } },
      adapter: Result.getOrElse(mcpSigningKeys(jwks), (error) => shouldNeverHappen(error.message)),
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
      allowDynamicClientRegistration: registration.dynamic,
      allowUnauthenticatedClientRegistration: registration.dynamic,
      clientRegistrationDefaultApplicationType: "infer",
      clientRegistrationDefaultScopes: ["offline_access", ...MCP_SCOPES],
      grantTypes: ["authorization_code", "refresh_token"],
      dpop: { signingAlgorithms: [] },
      rateLimit: { register: { window: 60 * 60, max: MCP_REGISTRATIONS_PER_HOUR } },
      customAccessTokenClaims: () => ({ [MCP_ISSUED_AT_CLAIM]: Date.now() }),
    }),
    ...(registration.metadataDocuments
      ? [
          cimd({
            fetchClientMetadataResource: createClientMetadataFetch(
              actionClientMetadataTransport(ctx),
            ),
            metadataProfile: "mcp-2026-07-28",
          }),
        ]
      : []),
  ];
}

const unsupportedRegistration = z.union([
  z.object({ backchannel_logout_uri: z.string() }),
  z.object({ token_endpoint_auth_method: z.string().trim().pipe(z.literal("private_key_jwt")) }),
  z.object({ dpop_bound_access_tokens: z.literal(true) }),
]);

const consentAccepted = z.object({ accept: z.literal(true) });

const GRANT_REFUSED = {
  "no-access": "You don't have access to this organisation, so you can't connect an AI assistant.",
  "assistants-off": "This organisation doesn't allow AI assistants.",
} as const;

function guardMcpRequests(ctx: GenericCtx<DataModel>) {
  return createAuthMiddleware(async (request) => {
    if (
      request.path === "/oauth2/register" &&
      unsupportedRegistration.safeParse(request.body).success
    ) {
      throw new APIError("BAD_REQUEST", {
        error: "invalid_client_metadata",
        error_description: "Back-channel logout, private_key_jwt and DPoP aren't supported",
      });
    }

    if (request.path !== "/oauth2/consent" || !consentAccepted.safeParse(request.body).success) {
      return;
    }

    if (!("runQuery" in ctx)) return;

    const session = await getSessionFromCtx(request);

    if (!session) throw new APIError("UNAUTHORIZED");

    const eligibility = await ctx.runQuery(internal.oauthGrants.grantEligibility, {
      subject: session.user.id,
    });

    if (eligibility !== "allowed") {
      throw new APIError("FORBIDDEN", {
        error: "access_denied",
        error_description: GRANT_REFUSED[eligibility],
      });
    }
  });
}

function httpPictureUrl(image: string | null | undefined): string | undefined {
  return image?.startsWith("https://") || image?.startsWith("http://") ? image : undefined;
}

/** Read `BETTER_AUTH_SECRET` or `AUTH_PROXY_SECRET` from `env`, rejecting missing or short values on non-local request-handling deployments. */
export function requireAuthSecret(
  name: "BETTER_AUTH_SECRET" | "AUTH_PROXY_SECRET",
  handlesRequests: boolean,
): string | undefined {
  const secret = env[name];
  const weak = !secret || secret.length < MIN_AUTH_SECRET_LENGTH;

  if (handlesRequests && weak && !isLocalDeployment()) {
    shouldNeverHappen(
      `Set ${name} on this Convex deployment to a random value of at least ${MIN_AUTH_SECRET_LENGTH} characters.`,
    );
  }

  return secret;
}

type McpServerOptions = { appUrl: string; registration: McpRegistration };

function createAuthOptions(ctx: GenericCtx<DataModel>, mcpServer: McpServerOptions | undefined) {
  const appUrl = findAppUrl();
  const handlesRequests = "runQuery" in ctx;
  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", handlesRequests);
  const jwks = configuredJwks();
  const authConfig = createAuthConfig(jwks);

  return {
    baseURL: appUrl,
    secret: requireAuthSecret("BETTER_AUTH_SECRET", handlesRequests),
    trustedOrigins: appUrl ? [appUrl] : [],
    database: refuseGrantsRevokedDuringIssue(authComponent.adapter(ctx)),
    disabledPaths: [
      "/token",
      "/oauth2/create-client",
      "/oauth2/update-client",
      "/oauth2/update-consent",
      "/oauth2/delete-consent",
    ],
    hooks: { before: guardMcpRequests(ctx) },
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
      ...(mcpServer ? mcpPlugins(ctx, mcpServer.appUrl, jwks, mcpServer.registration) : []),
    ],
  } satisfies BetterAuthOptions;
}

/** Build `BetterAuthOptions` for schema generation and the Better Auth adapter with MCP plugins enabled. */
export function createAuthSchemaOptions(ctx: GenericCtx<DataModel>) {
  return createAuthOptions(ctx, {
    appUrl: SCHEMA_APP_URL,
    registration: { dynamic: true, metadataDocuments: true },
  });
}

function mcpServerOptions(ctx: GenericCtx<DataModel>): McpServerOptions | undefined {
  const appUrl = "runQuery" in ctx ? findAppUrl() : undefined;

  return appUrl ? { appUrl, registration: configuredMcpRegistration() } : undefined;
}

/**
 * Create a Better Auth instance for the given Convex context, enabling MCP OAuth endpoints when an app URL is available.
 *
 * @throws {Error} A defect naming the environment variable when the OIDC issuer is not a URL or the static `JWKS` does not list signing keys.
 */
export function createAuth(ctx: GenericCtx<DataModel>) {
  return betterAuth(createAuthOptions(ctx, mcpServerOptions(ctx)));
}

/** Fetch the latest Better Auth JWKS key set. */
export const getLatestJwks = internalAction({
  args: {},
  handler: async (ctx) => await createAuth(ctx).api.getLatestJwks(),
});

/** Rotate Better Auth JWT signing keys. */
export const rotateKeys = internalAction({
  args: {},
  handler: async (ctx) => await createAuth(ctx).api.rotateKeys(),
});

/** Return public sign-in options, exposing the configured OIDC provider name or `null` if unconfigured. */
export const signInOptions = publicQuery({
  args: {},
  returns: v.object({ oidc: v.union(v.null(), v.object({ name: v.string() })) }),
  handler: () => {
    const provider = findOidcProvider();

    return { oidc: provider ? { name: provider.name } : null };
  },
});
