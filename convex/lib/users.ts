import type { UserIdentity } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { getOrganization } from "@/convex/lib/auth";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { grantAdminMembership } from "@/convex/lib/memberships";
import { DEFAULT_TIME_ZONE } from "@/shared/time-zone";
import { FALLBACK_COUNTRY } from "@/shared/phone";

/** Subset of the auth provider's `UserIdentity` persisted on a Huia user record. */
export type IdentityProfile = Pick<UserIdentity, "subject" | "email" | "name" | "pictureUrl">;

/** Upsert a user from an auth identity (preserving customised name and avatar and falling back to the stored email), ensure the Organisation exists, and bootstrap an initial Admin Membership on local deployments. */
export async function applyIdentity(
  ctx: MutationCtx,
  identity: IdentityProfile,
): Promise<Id<"users">> {
  const existing = await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();

  const name = identity.name?.trim() || undefined;
  const email = identity.email ?? existing?.email ?? "";
  const now = Date.now();

  if (!existing) {
    const userId = await ctx.db.insert("users", {
      subject: identity.subject,
      email,
      name,
      nameCustomized: false,
      profilePictureUrl: identity.pictureUrl,
      avatarCustomized: false,
      updatedAt: now,
    });

    await joinOrganization(ctx, userId);

    return userId;
  }

  const fields = {
    email,
    name: existing.nameCustomized ? existing.name : (name ?? existing.name),
    profilePictureUrl: existing.avatarCustomized
      ? existing.profilePictureUrl
      : (identity.pictureUrl ?? existing.profilePictureUrl),
  };

  const unchanged =
    existing.email === fields.email &&
    existing.name === fields.name &&
    existing.profilePictureUrl === fields.profilePictureUrl;

  if (!unchanged) await ctx.db.patch("users", existing._id, { ...fields, updatedAt: now });

  await joinOrganization(ctx, existing._id);

  return existing._id;
}

const PLACEHOLDER_ORG_NAME = "Organisation";

/** Return the single Organisation's ID, inserting a default Organisation record if none exists yet. */
export async function ensureOrg(ctx: MutationCtx): Promise<Id<"organizations">> {
  const org = await getOrganization(ctx);

  if (org) return org._id;

  return await ctx.db.insert("organizations", {
    name: PLACEHOLDER_ORG_NAME,
    timeZone: DEFAULT_TIME_ZONE,
    country: FALLBACK_COUNTRY,
    links: [],
    updatedAt: Date.now(),
  });
}

async function joinOrganization(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
  const orgId = await ensureOrg(ctx);

  if (!isLocalDeployment()) return;

  const activeAdmin = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_status_and_role", (q) =>
      q.eq("orgId", orgId).eq("status", "active").eq("role", "admin"),
    )
    .first();

  if (activeAdmin) return;

  await grantAdminMembership(ctx, orgId, userId);
}
