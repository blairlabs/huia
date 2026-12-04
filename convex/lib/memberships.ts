import { ConvexError } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import type { MembershipRole } from "@/shared/permissions";

export type MembershipState = Doc<"memberships">["status"];

export type MembershipRecordState =
  | { readonly kind: "none" }
  | { readonly kind: "active"; readonly role: MembershipRole }
  | { readonly kind: "inactive"; readonly role: MembershipRole };

export type MembershipEvent =
  | { readonly type: "grant-requested"; readonly role: MembershipRole }
  | { readonly type: "revoke-requested" };

export type MembershipTransition =
  | {
      readonly kind: "granted";
      readonly role: MembershipRole;
      readonly from: MembershipRecordState;
    }
  | {
      readonly kind: "role-changed";
      readonly fromRole: MembershipRole;
      readonly toRole: MembershipRole;
    }
  | { readonly kind: "already-has-role"; readonly role: MembershipRole }
  | { readonly kind: "revoked"; readonly role: MembershipRole }
  | { readonly kind: "already-inactive" };

export function deriveMembershipState(
  membership: { status: MembershipState; role: MembershipRole } | null,
): MembershipRecordState {
  if (!membership) return { kind: "none" };

  return { kind: membership.status, role: membership.role };
}

export function transitionMembership(
  state: MembershipRecordState,
  event: MembershipEvent,
): MembershipTransition {
  switch (event.type) {
    case "grant-requested":
      if (state.kind === "active") {
        return state.role === event.role
          ? { kind: "already-has-role", role: event.role }
          : { kind: "role-changed", fromRole: state.role, toRole: event.role };
      }

      return { kind: "granted", role: event.role, from: state };

    case "revoke-requested":
      return state.kind === "active"
        ? { kind: "revoked", role: state.role }
        : { kind: "already-inactive" };
  }
}

async function findMembership(ctx: MutationCtx, orgId: Id<"organizations">, userId: Id<"users">) {
  return await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();
}

async function assertNotLastActiveAdmin(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  message: string,
): Promise<void> {
  const activeAdmins = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_status_and_role", (q) =>
      q.eq("orgId", orgId).eq("status", "active").eq("role", "admin"),
    )
    .take(2);

  if (activeAdmins.length <= 1) throw new ConvexError(message);
}

export async function grantMembership(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
  role: MembershipRole,
): Promise<{ membershipId: Id<"memberships">; transition: MembershipTransition }> {
  const existing = await findMembership(ctx, orgId, userId);

  const transition = transitionMembership(deriveMembershipState(existing), {
    type: "grant-requested",
    role,
  });

  if (transition.kind === "already-has-role" && existing) {
    return { membershipId: existing._id, transition };
  }

  if (transition.kind === "role-changed" && transition.fromRole === "admin") {
    await assertNotLastActiveAdmin(ctx, orgId, "The last admin cannot be demoted");
  }

  const now = Date.now();
  let membershipId: Id<"memberships">;

  if (existing) {
    await ctx.db.patch("memberships", existing._id, {
      status: "active",
      role,
      updatedAt: now,
    });
    membershipId = existing._id;
  } else {
    membershipId = await ctx.db.insert("memberships", {
      orgId,
      userId,
      role,
      status: "active",
      updatedAt: now,
    });
  }

  return { membershipId, transition };
}

export async function grantAdminMembership(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<{ membershipId: Id<"memberships">; transition: MembershipTransition }> {
  return await grantMembership(ctx, orgId, userId, "admin");
}

export async function revokeMembership(
  ctx: MutationCtx,
  membership: Doc<"memberships">,
): Promise<MembershipTransition> {
  const transition = transitionMembership(deriveMembershipState(membership), {
    type: "revoke-requested",
  });

  if (transition.kind !== "revoked") return transition;

  if (transition.role === "admin") {
    await assertNotLastActiveAdmin(ctx, membership.orgId, "The last admin cannot be revoked");
  }

  await ctx.db.patch("memberships", membership._id, { status: "inactive", updatedAt: Date.now() });

  const user = await ctx.db.get("users", membership.userId);

  if (user) {
    await ctx.runMutation(components.betterAuth.oauthGrants.revokeUserGrants, {
      userId: user.subject,
    });
  }

  return transition;
}
