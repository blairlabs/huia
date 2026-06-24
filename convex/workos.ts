"use node";

import { v } from "convex/values";
import { WorkOS } from "@workos-inc/node";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

function mapRole(slug: string | undefined): "owner" | "member" {
  return slug === "admin" || slug === "owner" ? "owner" : "member";
}

function mapStatus(status: string | undefined): "pending" | "active" | "inactive" {
  if (status === "active") return "active";
  if (status === "inactive") return "inactive";
  return "pending";
}

/** Verify the WorkOS webhook signature and mirror the change into Convex. */
export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  handler: async (ctx, { payload, signature }): Promise<boolean> => {
    const apiKey = process.env.WORKOS_API_KEY;
    const secret = process.env.WORKOS_WEBHOOK_SECRET;
    if (!apiKey || !secret) {
      console.error("WorkOS env vars not configured");
      return false;
    }
    const workos = new WorkOS(apiKey);

    let event;
    try {
      event = await workos.webhooks.constructEvent({
        payload: JSON.parse(payload),
        sigHeader: signature,
        secret,
      });
    } catch (err) {
      console.error("Invalid WorkOS webhook signature", err);
      return false;
    }

    const data = event.data as Record<string, any>;
    switch (event.event) {
      case "user.created":
      case "user.updated":
        await ctx.runMutation(internal.users.upsertFromWorkos, {
          workosUserId: data.id,
          email: data.email,
          firstName: data.firstName ?? undefined,
          lastName: data.lastName ?? undefined,
          profilePictureUrl: data.profilePictureUrl ?? undefined,
        });
        break;
      case "user.deleted":
        await ctx.runMutation(internal.users.deleteFromWorkos, {
          workosUserId: data.id,
        });
        break;
      case "organization.created":
      case "organization.updated":
        await ctx.runMutation(internal.organizations.upsertFromWorkos, {
          workosOrgId: data.id,
          name: data.name,
        });
        break;
      case "organization.deleted":
        await ctx.runMutation(internal.organizations.deleteFromWorkos, {
          workosOrgId: data.id,
        });
        break;
      case "organization_membership.created":
      case "organization_membership.updated":
        await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, {
          workosMembershipId: data.id,
          workosOrgId: data.organizationId,
          workosUserId: data.userId,
          role: mapRole(data.role?.slug),
          status: mapStatus(data.status),
        });
        break;
      case "organization_membership.deleted":
        await ctx.runMutation(internal.organizations.deleteMembershipFromWorkos, {
          workosMembershipId: data.id,
        });
        break;
      default:
        break;
    }
    return true;
  },
});
