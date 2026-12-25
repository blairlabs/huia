import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import {
  MCP_ASSISTANTS_OFF_MESSAGE,
  MCP_GRANT_REVOKED_MESSAGE,
  MCP_ISSUED_AT_CLAIM,
  MCP_SCOPE_DENIED_MESSAGES,
  MCP_SENDER_CONSTRAINED_MESSAGE,
  MCP_SESSION_ONLY_MESSAGE,
  aiAssistantsAllowed,
  effectiveMcpScopes,
  mcpIssuerUrl,
  mcpScopeGrants,
} from "@/shared/mcp";
import type { McpScope } from "@/shared/mcp";
import { hasPermission } from "@/shared/permissions";
import type { MembershipRole, Permission } from "@/shared/permissions";
import { shouldNeverHappen } from "@/shared/defects";

const mcpTokenClaims = z.object({
  scope: z.string().default(""),
  client_id: z.string().default(""),
  [MCP_ISSUED_AT_CLAIM]: z.number().default(0),
  "cnf.jkt": z.string().optional(),
  cnf: z.object({ jkt: z.string() }).optional(),
});

/** Identifies an AI assistant Connected app acting on behalf of a person through MCP. */
export type CallerVia = { kind: "mcp"; clientName: string };

/** Access mode required by a Convex handler: an MCP scope or `"session-only"` to block AI assistants. */
export type CallerAccess = McpScope | "session-only";

/** Permissions that always require a signed-in browser session and are denied to Connected apps. */
export const MCP_SESSION_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "access:manage",
  "allowlist:manage",
  "notifications:manage",
  "badges:manage",
  "badges:reprint",
]);

type Caller = {
  identity: UserIdentity;
  via: CallerVia | undefined;
  mcpScopes: readonly McpScope[] | undefined;
};

function isMcpIdentity(identity: UserIdentity): boolean {
  const appUrl = findAppUrl();

  return appUrl !== undefined && identity.issuer === mcpIssuerUrl(appUrl);
}

async function requireMcpGrant(
  ctx: QueryCtx | MutationCtx,
  identity: UserIdentity,
  access: McpScope,
): Promise<{ via: CallerVia; mcpScopes: readonly McpScope[] }> {
  const parsedClaims = mcpTokenClaims.safeParse(identity);

  if (!parsedClaims.success) {
    const paths = parsedClaims.error.issues.map((issue) => issue.path.join("."));

    return shouldNeverHappen(
      `An MCP access token from Huia's issuer has malformed claims: ${paths.join(", ")}`,
    );
  }

  const claims = parsedClaims.data;

  if (claims.cnf || claims["cnf.jkt"]) throw new ConvexError(MCP_SENDER_CONSTRAINED_MESSAGE);

  if (!mcpScopeGrants(claims.scope, access)) {
    throw new ConvexError(MCP_SCOPE_DENIED_MESSAGES[access]);
  }

  const org = await getOrganization(ctx);

  if (org && !aiAssistantsAllowed(org)) throw new ConvexError(MCP_ASSISTANTS_OFF_MESSAGE);

  const grant = await ctx.runQuery(components.betterAuth.oauthGrants.activeGrant, {
    userId: identity.subject,
    clientId: claims.client_id,
  });

  if (!grant || claims[MCP_ISSUED_AT_CLAIM] < grant.grantedAt) {
    throw new ConvexError(MCP_GRANT_REVOKED_MESSAGE);
  }

  if (!mcpScopeGrants(grant.scopes.join(" "), access)) {
    throw new ConvexError(MCP_SCOPE_DENIED_MESSAGES[access]);
  }

  return {
    via: { kind: "mcp", clientName: grant.clientName },
    mcpScopes: effectiveMcpScopes(claims.scope, grant.scopes),
  };
}

async function readCaller(
  ctx: QueryCtx | MutationCtx,
  access: CallerAccess,
): Promise<Caller | null> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) return null;

  if (!isMcpIdentity(identity)) return { identity, via: undefined, mcpScopes: undefined };

  if (access === "session-only") throw new ConvexError(MCP_SESSION_ONLY_MESSAGE);

  const grant = await requireMcpGrant(ctx, identity, access);

  return { identity, via: grant.via, mcpScopes: grant.mcpScopes };
}

async function findUserBySubject(
  ctx: QueryCtx | MutationCtx,
  subject: string,
): Promise<Doc<"users"> | null> {
  return await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", subject))
    .unique();
}

/**
 * Returns the authenticated user document when allowed by `access`, or `null` when unauthenticated or absent.
 * Rejects MCP callers whose token or Connected app grant does not permit `access`.
 */
export async function getCurrentUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"users"> | null> {
  const caller = await readCaller(ctx, access);

  return caller ? await findUserBySubject(ctx, caller.identity.subject) : null;
}

/** Returns the caller's verified identity after enforcing `access` on MCP tokens; rejects unauthenticated callers. */
export async function requireIdentity(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<UserIdentity> {
  const caller = await readCaller(ctx, access);

  if (!caller) throw new ConvexError("Not authenticated");

  return caller.identity;
}

/** Returns the user document for a browser session only, rejecting unauthenticated callers and all MCP tokens. */
export async function requireSessionUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) throw new ConvexError("Not authenticated");

  if (isMcpIdentity(identity)) throw new ConvexError(MCP_SESSION_ONLY_MESSAGE);

  const user = await findUserBySubject(ctx, identity.subject);

  if (!user) throw new ConvexError("Not authenticated");

  return user;
}

/** Returns the single Organisation document if setup has completed, or `null` before initial setup. */
export async function getOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations"> | null> {
  return await ctx.db.query("organizations").first();
}

/** Returns the single Organisation document, rejecting the call if the Organisation is not set up. */
export async function requireOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations">> {
  const org = await getOrganization(ctx);

  if (!org) {
    throw new ConvexError(
      "Organisation is not set up. Run setup:createAdmin on the Convex deployment to create it.",
    );
  }

  return org;
}

/** Returns the authenticated caller's active Membership in `orgId` for `access`, or `null` if unavailable. */
export async function getMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
  access: McpScope,
): Promise<Doc<"memberships"> | null> {
  const user = await getCurrentUser(ctx, access);

  if (!user) return null;

  return await getActiveMembershipForUser(ctx, orgId, user._id);
}

/** Returns `userId`'s Membership in `orgId` only when its status is `"active"`, or `null` otherwise. */
export async function getActiveMembershipForUser(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<Doc<"memberships"> | null> {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();

  if (!membership || membership.status !== "active") return null;

  return membership;
}

/** Returns the caller's active Membership in the Organisation for `access`, or `null` if none exists. */
export async function getCurrentMembership(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"memberships"> | null> {
  const org = await getOrganization(ctx);

  if (!org) return null;

  return await getMembership(ctx, org._id, access);
}

/** Authenticated caller context with Organisation, user, and active Membership, plus MCP metadata when invoked by an AI assistant. */
export type MemberActionContext = {
  org: Doc<"organizations">;
  user: Doc<"users">;
  membership: Doc<"memberships">;
  role: MembershipRole;
  via?: CallerVia;
  mcpScopes?: readonly McpScope[];
};

/** Authenticated caller context extended with a synchronous `can` helper for role-based permission checks. */
export type MemberContext = MemberActionContext & {
  can: (permission: Permission) => boolean;
};

/** Attaches a role-based `can` permission checker to a `MemberActionContext`. */
export function withMemberCapabilities(base: MemberActionContext): MemberContext {
  return {
    ...base,
    can: (permission: Permission) => hasPermission(base.role, permission),
  };
}

/**
 * Enforces Organisation setup, active Membership, `permission`, and `access`,
 * upgrading `MCP_SESSION_ONLY_PERMISSIONS` to `"session-only"`.
 */
export async function requireMemberActionContextData(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
  access: CallerAccess,
): Promise<MemberActionContext> {
  const effectiveAccess: CallerAccess = MCP_SESSION_ONLY_PERMISSIONS.has(permission)
    ? "session-only"
    : access;

  const org = await requireOrganization(ctx);
  const caller = await readCaller(ctx, effectiveAccess);
  const user = caller ? await findUserBySubject(ctx, caller.identity.subject) : null;

  if (!caller || !user) throw new ConvexError("You do not have access to this organisation");

  const membership = await getActiveMembershipForUser(ctx, org._id, user._id);

  if (!membership) throw new ConvexError("You do not have access to this organisation");

  if (!hasPermission(membership.role, permission)) {
    throw new ConvexError(
      "You do not have permission to perform this action. Ask an admin for a role that allows it.",
    );
  }

  return {
    org,
    user,
    membership,
    role: membership.role,
    via: caller.via,
    mcpScopes: caller.mcpScopes,
  };
}

/** Enforces active Membership and `permission` like `requireMemberActionContextData`, adding a `can` helper. */
export async function requireMemberContext(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
  access: CallerAccess,
): Promise<MemberContext> {
  return withMemberCapabilities(await requireMemberActionContextData(ctx, permission, access));
}
