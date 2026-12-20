import type { BetterAuthOptions } from "better-auth";
import type { AdapterFactory } from "better-auth/adapters";
import { APIError } from "better-auth/api";
import { ConvexError } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { MutationCtx } from "@/convex/_generated/server";
import type { OAuthGrantOwner } from "@/convex/lib/oauthAuthorizationCodes";

/** Error message refusing an OAuth code or refresh token whose consent was revoked while it was being issued, carried as `ConvexError` data. */
export const GRANT_REVOKED_DURING_ISSUE =
  "This connected app's access was revoked. Ask the person to connect the app again.";

/**
 * Refuses to store an OAuth code or refresh token unless its owner still holds a consent for the client.
 *
 * Runs as a Better Auth create trigger, inside the insert's transaction, so it can't interleave with a revocation.
 *
 * @throws {ConvexError} `GRANT_REVOKED_DURING_ISSUE` when the consent is gone, rolling back the insert.
 */
export async function requireConsentForGrantRecord(
  ctx: MutationCtx,
  owner: OAuthGrantOwner,
): Promise<void> {
  if (await ctx.runQuery(components.betterAuth.oauthGrants.consentExists, owner)) return;

  throw new ConvexError(GRANT_REVOKED_DURING_ISSUE);
}

/** Wraps a Better Auth adapter so a write refused by `requireConsentForGrantRecord` answers the OAuth request with `invalid_grant` rather than a server error. */
export function refuseGrantsRevokedDuringIssue<Options extends BetterAuthOptions>(
  factory: AdapterFactory<Options>,
): AdapterFactory<Options> {
  return (options) => {
    const adapter = factory(options);

    return {
      ...adapter,
      create: async (data) => {
        try {
          return await adapter.create(data);
        } catch (cause) {
          if (!(cause instanceof ConvexError) || cause.data !== GRANT_REVOKED_DURING_ISSUE) {
            throw cause;
          }

          throw new APIError("BAD_REQUEST", {
            error: "invalid_grant",
            error_description: GRANT_REVOKED_DURING_ISSUE,
          });
        }
      },
    };
  };
}
