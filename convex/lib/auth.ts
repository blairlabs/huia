import type { UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { mcpIssuerUrl, mcpScopeGrants, type McpScope } from "@/shared/mcp";
import { hasPermission, type MembershipRole, type Permission } from "@/shared/permissions";

const MCP_SCOPE_DENIED: Record<McpScope, string> = {
  read: "This app wasn't given access to read your organisation. Reconnect it and allow read access.",
  manage:
    "This app was only given read access. Reconnect it and allow manage access to make changes.",
};

const MCP_SENDER_CONSTRAINED =
  "This app's access is bound to a key that Huia can't check. Reconnect it without DPoP.";

const mcpTokenClaims = z.object({
  scope: z.string().default(""),
  "cnf.jkt": z.string().optional(),
  cnf: z.object({ jkt: z.string() }).optional(),
});

function assertMcpScope(identity: UserIdentity, access: McpScope): void {
  const appUrl = findAppUrl();

  if (!appUrl || identity.issuer !== mcpIssuerUrl(appUrl)) return;

  const claims = mcpTokenClaims.parse(identity);

  if (claims.cnf || claims["cnf.jkt"]) throw new ConvexError(MCP_SENDER_CONSTRAINED);

  if (!mcpScopeGrants(claims.scope, access)) {
    throw new ConvexError(MCP_SCOPE_DENIED[access]);
  }
}

async function readIdentity(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<UserIdentity | null> {
  const identity = await ctx.auth.getUserIdentity();

  if (identity) assertMcpScope(identity, access);

  return identity;
}

export async function getCurrentUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"users"> | null> {
  const identity = await readIdentity(ctx, access);

  if (!identity) return null;

  return await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();
}

export async function requireIdentity(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<UserIdentity> {
  const identity = await readIdentity(ctx, access);

  if (!identity) throw new ConvexError("Not authenticated");

  return identity;
}

export async function requireUser(
  ctx: QueryCtx | MutationCtx,
  access: McpScope,
): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx, access);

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
  const user = await getCurrentUser(ctx, access);

  if (!user) throw new ConvexError("You do not have access to this organisation");

  const membership = await getActiveMembershipForUser(ctx, org._id, user._id);

  if (!membership) throw new ConvexError("You do not have access to this organisation");

  if (!hasPermission(membership.role, permission)) {
    throw new ConvexError("You do not have permission to perform this action");
  }

  return { org, user, membership, role: membership.role };
}

export async function requireMemberContext(
  ctx: QueryCtx | MutationCtx,
  permission: Permission,
  access: McpScope,
): Promise<MemberContext> {
  return withMemberCapabilities(await requireMemberActionContextData(ctx, permission, access));
}
