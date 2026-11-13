import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type MembershipState = Doc<"memberships">["status"];

export type MembershipRecordState = MembershipState | "none";

export type MembershipEvent = { type: "grant-requested" } | { type: "revoke-requested" };

export type MembershipTransition =
  | { kind: "granted"; from: MembershipRecordState }
  | { kind: "already-active" }
  | { kind: "revoked" }
  | { kind: "already-inactive" };

export function deriveMembershipState(
  membership: { status: MembershipState } | null,
): MembershipRecordState {
  return membership?.status ?? "none";
}

export function transitionMembership(
  state: MembershipRecordState,
  event: MembershipEvent,
): MembershipTransition {
  switch (event.type) {
    case "grant-requested":
      return state === "active" ? { kind: "already-active" } : { kind: "granted", from: state };

    case "revoke-requested":
      if (state === "none") throw new ConvexError("Membership not found");

      return state === "active" ? { kind: "revoked" } : { kind: "already-inactive" };
  }
}

async function findMembership(ctx: MutationCtx, orgId: Id<"organizations">, userId: Id<"users">) {
  return await ctx.db
    .query("memberships")
    .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();
}

export async function grantAdminMembership(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<{ membershipId: Id<"memberships">; transition: MembershipTransition }> {
  const existing = await findMembership(ctx, orgId, userId);

  const transition = transitionMembership(deriveMembershipState(existing), {
    type: "grant-requested",
  });

  if (transition.kind === "already-active" && existing) {
    return { membershipId: existing._id, transition };
  }

  const now = Date.now();
  let membershipId: Id<"memberships">;

  if (existing) {
    await ctx.db.patch("memberships", existing._id, { status: "active", updatedAt: now });
    membershipId = existing._id;
  } else {
    membershipId = await ctx.db.insert("memberships", {
      orgId,
      userId,
      status: "active",
      updatedAt: now,
    });
  }

  return { membershipId, transition };
}

export async function upsertAdminMembership(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<Id<"memberships">> {
  const { membershipId } = await grantAdminMembership(ctx, orgId, userId);

  return membershipId;
}

export async function revokeAdminMembership(
  ctx: MutationCtx,
  membership: Doc<"memberships">,
): Promise<MembershipTransition> {
  const transition = transitionMembership(deriveMembershipState(membership), {
    type: "revoke-requested",
  });

  if (transition.kind !== "revoked") return transition;

  const activeAdmins = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", membership.orgId).eq("status", "active"))
    .take(2);

  if (activeAdmins.length <= 1) throw new ConvexError("The last admin cannot be revoked");

  await ctx.db.patch("memberships", membership._id, { status: "inactive", updatedAt: Date.now() });

  return transition;
}
