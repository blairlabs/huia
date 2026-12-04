import { v } from "convex/values";
import { components } from "@/convex/_generated/api";
import { internalQuery, type QueryCtx } from "@/convex/_generated/server";
import { getActiveMembershipForUser, getOrganization, requireSessionUser } from "@/convex/lib/auth";
import { publicMutation, publicQuery } from "@/convex/lib/functions";
import { aiAssistantsAllowed } from "@/shared/mcp";

const connectedAppClient = v.object({
  clientId: v.string(),
  name: v.string(),
  uri: v.union(v.string(), v.null()),
  verifiedHost: v.union(v.string(), v.null()),
  iconUrl: v.union(v.string(), v.null()),
});

const connectedApp = v.object({
  client: connectedAppClient,
  scopes: v.array(v.string()),
  grantedAt: v.number(),
});

export const consentClient = publicQuery({
  args: { clientId: v.string() },
  returns: v.union(connectedAppClient, v.null()),
  handler: async (ctx, { clientId }) => {
    await requireSessionUser(ctx);

    return await ctx.runQuery(components.betterAuth.oauthGrants.client, { clientId });
  },
});

export const listMine = publicQuery({
  args: {},
  returns: v.array(connectedApp),
  handler: async (ctx) => {
    const user = await requireSessionUser(ctx);

    return await ctx.runQuery(components.betterAuth.oauthGrants.listForUser, {
      userId: user.subject,
    });
  },
});

export const revoke = publicMutation({
  args: { clientId: v.string() },
  returns: v.null(),
  handler: async (ctx, { clientId }) => {
    const user = await requireSessionUser(ctx);

    await ctx.runMutation(components.betterAuth.oauthGrants.revokeGrant, {
      userId: user.subject,
      clientId,
    });

    return null;
  },
});

async function readAiAssistantsAllowed(ctx: QueryCtx): Promise<boolean> {
  const org = await getOrganization(ctx);

  return org !== null && aiAssistantsAllowed(org);
}

export const assistantsAllowed = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: readAiAssistantsAllowed,
});

export const grantEligibility = internalQuery({
  args: { subject: v.string() },
  returns: v.union(v.literal("allowed"), v.literal("assistants-off"), v.literal("no-access")),
  handler: async (ctx, { subject }) => {
    const org = await getOrganization(ctx);

    if (!org || !aiAssistantsAllowed(org)) return "assistants-off";

    const user = await ctx.db
      .query("users")
      .withIndex("by_subject", (q) => q.eq("subject", subject))
      .unique();

    const membership = user ? await getActiveMembershipForUser(ctx, org._id, user._id) : null;

    return membership ? "allowed" : "no-access";
  },
});
