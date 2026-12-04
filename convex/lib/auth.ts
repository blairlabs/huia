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
  type McpScope,
} from "@/shared/mcp";
import { hasPermission, type MembershipRole, type Permission } from "@/shared/permissions";

const mcpTokenClaims = z.object({
  scope: z.string().default(""),
  client_id: z.string().default(""),
  [MCP_ISSUED_AT_CLAIM]: z.number().default(0),
  "cnf.jkt": z.string().optional(),
  cnf: z.object({ jkt: z.string() }).optional(),
});

export type CallerVia = { kind: "mcp"; clientName: string };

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
  const claims = mcpTokenClaims.parse(identity);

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

async function readCaller(ctx: QueryCtx | MutationCtx, access: McpScope): Promise<Caller | null> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) return null;

  if (!isMcpIdentity(identity)) return { identity, via: undefined, mcpScopes: undefined };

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

export async function getCurrentUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"users"> | null> {
  const caller = await readCaller(ctx, access);

  return caller ? await findUserBySubject(ctx, caller.identity.subject) : null;
}

export async function requireIdentity(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<UserIdentity> {
  const caller = await readCaller(ctx, access);

  if (!caller) throw new ConvexError("Not authenticated");

  return caller.identity;
}

export async function requireCallingUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<{ user: Doc<"users">; via: CallerVia | undefined }> {
  const caller = await readCaller(ctx, access);
  const user = caller ? await findUserBySubject(ctx, caller.identity.subject) : null;

  if (!caller || !user) throw new ConvexError("Not authenticated");

  return { user, via: caller.via };
}

export async function requireUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"users">> {
  return (await requireCallingUser(ctx, access)).user;
}

export async function requireSessionUser(ctx: QueryCtx | MutationCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) throw new ConvexError("Not authenticated");

  if (isMcpIdentity(identity)) throw new ConvexError(MCP_SESSION_ONLY_MESSAGE);

  const user = await findUserBySubject(ctx, identity.subject);

  if (!user) throw new ConvexError("Not authenticated");

  return user;
}

export async function getOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations"> | null> {
  return await ctx.db.query("organizations").first();
}

export async function requireOrganization(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"organizations">> {
  const org = await getOrganization(ctx);

  if (!org) throw new ConvexError("Organisation is not set up");

  return org;
}

export async function getMembership(
  ctx: QueryCtx | MutationCtx,
  orgId: Id<"organizations">,
  access: McpScope,
): Promise<Doc<"memberships"> | null> {
  const user = await getCurrentUser(ctx, access);

  if (!user) return null;

  return await getActiveMembershipForUser(ctx, orgId, user._id);
}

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

export async function getCurrentMembership(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"memberships"> | null> {
  const org = await getOrganization(ctx);

  if (!org) return null;

  return await getMembership(ctx, org._id, access);
}

export type MemberActionContext = {
  org: Doc<"organizations">;
  user: Doc<"users">;
  membership: Doc<"memberships">;
  role: MembershipRole;
  via?: CallerVia;
  mcpScopes?: readonly McpScope[];
};

export type MemberContext = MemberActionContext & {
  can: (permission: Permission) => boolean;
};

export function withMemberCapabilities(base: MemberActionContext): MemberContext {
  return {
    ...base,
    can: (permission: Permission) => hasPermission(base.role, permission),
  };
}

export async function requireMemberActionContextData(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
  access: McpScope,
): Promise<MemberActionContext> {
  const org = await requireOrganization(ctx);
  const caller = await readCaller(ctx, access);
  const user = caller ? await findUserBySubject(ctx, caller.identity.subject) : null;

  if (!caller || !user) throw new ConvexError("You do not have access to this organisation");

  const membership = await getActiveMembershipForUser(ctx, org._id, user._id);

  if (!membership) throw new ConvexError("You do not have access to this organisation");

  if (!hasPermission(membership.role, permission)) {
    throw new ConvexError("You do not have permission to perform this action");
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

export async function requireMemberContext(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
  access: McpScope,
): Promise<MemberContext> {
  return withMemberCapabilities(await requireMemberActionContextData(ctx, permission, access));
}
