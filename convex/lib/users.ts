import type { UserIdentity } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { getOrganization } from "@/convex/lib/auth";
import { grantAdminMembership } from "@/convex/lib/memberships";
import { DEFAULT_TIME_ZONE } from "@/shared/time-zone";

export type IdentityProfile = Pick<
  UserIdentity,
  "subject" | "email" | "givenName" | "familyName" | "pictureUrl"
>;

export function nameFromIdentity(identity: IdentityProfile): string | undefined {
  return [identity.givenName, identity.familyName].filter(Boolean).join(" ") || undefined;
}

export async function applyIdentity(
  ctx: MutationCtx,
  identity: IdentityProfile,
): Promise<Id<"users">> {
  const existing = await ctx.db
    .query("users")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();

  const name = nameFromIdentity(identity);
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

    await grantFirstAdmin(ctx, userId);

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

  await grantFirstAdmin(ctx, existing._id);

  return existing._id;
}

const PLACEHOLDER_ORG_NAME = "Organisation";

async function ensureOrg(ctx: MutationCtx): Promise<Id<"organizations">> {
  const org = await getOrganization(ctx);

  if (org) return org._id;

  return await ctx.db.insert("organizations", {
    name: PLACEHOLDER_ORG_NAME,
    timeZone: DEFAULT_TIME_ZONE,
    links: [],
    updatedAt: Date.now(),
  });
}

async function grantFirstAdmin(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
  const orgId = await ensureOrg(ctx);

  const activeAdmin = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "active"))
    .first();

  if (activeAdmin) return;

  await grantAdminMembership(ctx, orgId, userId);
}
