"use node";

import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { NotFoundException, WorkOS, type WorkOSOptions } from "@workos-inc/node";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { parseEmulatorUrl } from "./lib/emulatorUrl";
import { isLocalDeployment } from "./lib/localMode";

function mapRole(slug: string | undefined): "owner" | "member" {
  return slug === "admin" || slug === "owner" ? "owner" : "member";
}

function mapStatus(status: string | undefined): "pending" | "active" | "inactive" {
  if (status === "active") return "active";
  if (status === "inactive") return "inactive";
  return "pending";
}

// `pnpm dev` points a local backend at WorkOS Emulate through
// WORKOS_EMULATOR_URL. Ignored on cloud deployments, so nothing there can
// redirect WorkOS traffic.
function emulatorOptions(): Pick<WorkOSOptions, "apiHostname" | "port" | "https"> {
  const endpoint = isLocalDeployment()
    ? parseEmulatorUrl(process.env.WORKOS_EMULATOR_URL)
    : undefined;
  return endpoint
    ? { apiHostname: endpoint.host, port: endpoint.port, https: endpoint.secure }
    : {};
}

function findWorkos(): WorkOS | null {
  const apiKey = process.env.WORKOS_API_KEY;
  return apiKey ? new WorkOS({ apiKey, ...emulatorOptions() }) : null;
}

function getWorkos(): WorkOS {
  const workos = findWorkos();
  if (!workos) throw new ConvexError("WorkOS is not configured");
  return workos;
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

type MembershipEvent = {
  workosMembershipId: string;
  workosOrgId: string;
  workosUserId: string;
  role: "owner" | "member";
  status: "pending" | "active" | "inactive";
};

// WorkOS delivers each webhook independently, so a membership event can arrive
// before the user or organisation it names (WorkOS Emulate does this for
// invitations). Mirror the missing rows from WorkOS before applying the
// membership.
async function mirrorMembershipEvent(
  ctx: ActionCtx,
  workos: WorkOS,
  membership: MembershipEvent,
): Promise<void> {
  const linksExist: boolean = await ctx.runQuery(internal.organizations.membershipLinksExist, {
    workosOrgId: membership.workosOrgId,
    workosUserId: membership.workosUserId,
  });
  if (!linksExist) {
    const [user, organization] = await Promise.all([
      workos.userManagement.getUser(membership.workosUserId),
      workos.organizations.getOrganization(membership.workosOrgId),
    ]);
    await ctx.runMutation(internal.users.upsertFromWorkos, {
      workosUserId: user.id,
      email: user.email,
      firstName: user.firstName ?? undefined,
      lastName: user.lastName ?? undefined,
      profilePictureUrl: user.profilePictureUrl ?? undefined,
    });
    await ctx.runMutation(internal.organizations.upsertFromWorkos, {
      workosOrgId: organization.id,
      name: organization.name,
      externalId: organization.externalId ?? undefined,
    });
  }
  await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, membership);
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

/**
 * Deletes the WorkOS membership. On a local backend a 404 is not "already
 * gone": WorkOS Emulate mints a new membership id at every startup, and the
 * seed cannot pin the id Convex stored. Look the live membership up by
 * organisation and user and delete that. A cloud 404 means WorkOS already
 * removed it, so there is nothing to look up.
 */
async function deleteWorkosMembership(
  workos: WorkOS,
  workosMembershipId: string,
  workosOrgId: string,
  workosUserId: string,
) {
  try {
    await workos.userManagement.deleteOrganizationMembership(workosMembershipId);
    return;
  } catch (err) {
    if (!(err instanceof NotFoundException)) throw err;
  }
  if (!isLocalDeployment()) return;

  const listed = await workos.userManagement.listOrganizationMemberships({
    organizationId: workosOrgId,
    userId: workosUserId,
    statuses: ["active", "pending", "inactive"],
  });
  const memberships = await listed.autoPagination();
  for (const membership of memberships) {
    try {
      await workos.userManagement.deleteOrganizationMembership(membership.id);
    } catch (err) {
      if (!(err instanceof NotFoundException)) throw err;
    }
  }
}

export const deleteOrganizationMembershipFromWorkos = internalAction({
  args: {
    workosMembershipId: v.string(),
    workosOrgId: v.string(),
    workosUserId: v.string(),
  },
  handler: async (_ctx, { workosMembershipId, workosOrgId, workosUserId }) => {
    await deleteWorkosMembership(getWorkos(), workosMembershipId, workosOrgId, workosUserId);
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
    const workos = findWorkos();
    const secret = process.env.WORKOS_WEBHOOK_SECRET;
    if (!workos || !secret) {
      console.error("WorkOS env vars not configured");
      return false;
    }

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
        await mirrorMembershipEvent(ctx, workos, {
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
