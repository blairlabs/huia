"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { NotFoundException, WorkOS } from "@workos-inc/node";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";

function mapRole(slug: string | undefined): "owner" | "member" {
  return slug === "admin" || slug === "owner" ? "owner" : "member";
}

function mapStatus(status: string | undefined): "pending" | "active" | "inactive" {
  if (status === "active") return "active";
  if (status === "inactive") return "inactive";
  return "pending";
}

function getWorkos(): WorkOS {
  const apiKey = process.env.WORKOS_API_KEY;
  if (!apiKey) throw new ConvexError("WorkOS is not configured");
  return new WorkOS(apiKey);
}

async function deleteWorkosOrgAfterProvisionFailure(workos: WorkOS, workosOrgId: string) {
  try {
    await workos.organizations.deleteOrganization(workosOrgId);
  } catch (deleteErr) {
    if (!(deleteErr instanceof NotFoundException)) {
      console.error("Failed to clean up WorkOS org after provision error", deleteErr);
    }
  }
}

// Create a WorkOS organisation linked to a Convex org, add the user as an admin
// membership, and mirror the resulting ids back into Convex. If membership
// creation fails, the just-created WorkOS org is rolled back (ignoring an
// already-deleted org) before the error propagates.
async function provisionWorkosOrg(
  ctx: ActionCtx,
  args: { orgId: Id<"organizations">; name: string; workosUserId: string },
): Promise<{ workosOrgId: string; org: Doc<"organizations"> | null }> {
  const workos = getWorkos();
  const workosOrg = await workos.organizations.createOrganization({
    name: args.name,
    externalId: args.orgId,
  });
  try {
    const workosMembership = await workos.userManagement.createOrganizationMembership({
      organizationId: workosOrg.id,
      userId: args.workosUserId,
      roleSlug: "admin",
    });

    const org: Doc<"organizations"> | null = await ctx.runMutation(
      internal.organizations.finalizeWorkosProvision,
      {
        orgId: args.orgId,
        workosOrgId: workosOrg.id,
        workosMembershipId: workosMembership.id,
      },
    );

    if (!org) {
      await deleteWorkosOrgAfterProvisionFailure(workos, workosOrg.id);
      throw new ConvexError("Failed to finalize organisation provision");
    }

    return { workosOrgId: workosOrg.id, org };
  } catch (err) {
    await deleteWorkosOrgAfterProvisionFailure(workos, workosOrg.id);
    throw err;
  }
}

export const createOrganization = action({
  args: { name: v.string() },
  handler: async (ctx, { name }): Promise<Doc<"organizations"> | null> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated");

    const orgId: Id<"organizations"> = await ctx.runMutation(internal.organizations.insertPending, {
      name,
      workosUserId: identity.subject,
    });

    const { org } = await provisionWorkosOrg(ctx, {
      orgId,
      name,
      workosUserId: identity.subject,
    });
    return org;
  },
});

export const deleteOrganizationFromWorkos = internalAction({
  args: { workosOrgId: v.string() },
  handler: async (_ctx, { workosOrgId }) => {
    const workos = getWorkos();
    try {
      await workos.organizations.deleteOrganization(workosOrgId);
    } catch (err) {
      if (!(err instanceof NotFoundException)) throw err;
    }
  },
});

export const deleteOrganizationMembershipFromWorkos = internalAction({
  args: { workosMembershipId: v.string() },
  handler: async (_ctx, { workosMembershipId }) => {
    const workos = getWorkos();
    try {
      await workos.userManagement.deleteOrganizationMembership(workosMembershipId);
    } catch (err) {
      if (!(err instanceof NotFoundException)) throw err;
    }
  },
});

export const inviteMember = action({
  args: {
    orgId: v.id("organizations"),
    email: v.string(),
  },
  handler: async (ctx, { orgId, email }) => {
    await ctx.runQuery(internal.organizations.assertOwner, { orgId });

    let workosOrgId = await ctx.runQuery(internal.organizations.getWorkosOrgId, { orgId });
    if (workosOrgId.startsWith("local_")) {
      workosOrgId = await ctx.runAction(internal.workos.provisionOrganization, { orgId });
    }

    const workos = getWorkos();
    await workos.userManagement.sendInvitation({
      email: email.trim(),
      organizationId: workosOrgId,
    });
  },
});

export const provisionOrganization = internalAction({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }): Promise<string> => {
    const details: {
      name: string;
      workosOrgId: string;
      workosUserId: string;
    } | null = await ctx.runQuery(internal.organizations.getProvisionDetails, { orgId });
    if (!details) throw new ConvexError("Organisation not found");
    if (!details.workosOrgId.startsWith("local_")) return details.workosOrgId;

    const { workosOrgId } = await provisionWorkosOrg(ctx, {
      orgId,
      name: details.name,
      workosUserId: details.workosUserId,
    });
    return workosOrgId;
  },
});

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
          externalId: data.externalId ?? undefined,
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
