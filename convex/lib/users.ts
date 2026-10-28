import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getOrganization } from "./auth";
import { upsertAdminMembership } from "./memberships";
import { DEFAULT_TIME_ZONE } from "./timeZone";

export type IdentityProfile = {
  subject: string;
  email?: string;
  givenName?: string;
  familyName?: string;
  pictureUrl?: string;
};

/** "Olivia" + "Owner" becomes "Olivia Owner"; a missing half is just the other. */
export function nameFromIdentity(identity: IdentityProfile): string | undefined {
  return [identity.givenName, identity.familyName].filter(Boolean).join(" ") || undefined;
}

/**
 * Applies a signed-in identity to the user row.
 *
 * Name and photo start from the identity provider and keep tracking it until
 * the person edits them in Lectern (`nameCustomized` / `avatarCustomized`).
 * Email always follows the token: signing in is the email change.
 */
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
    // Keep the last known photo when the token omits `picture`, matching the
    // name rule. A token with a picture still refreshes it.
    profilePictureUrl: existing.avatarCustomized
      ? existing.profilePictureUrl
      : (identity.pictureUrl ?? existing.profilePictureUrl),
  };

  // This runs on every authenticated client mount. Skip the write when nothing
  // changed so concurrent mounts (multiple tabs/refreshes) don't contend on the
  // same user document and trigger OCC retries.
  const unchanged =
    existing.email === fields.email &&
    existing.name === fields.name &&
    existing.profilePictureUrl === fields.profilePictureUrl;

  if (!unchanged) await ctx.db.patch("users", existing._id, { ...fields, updatedAt: now });

  await grantFirstAdmin(ctx, existing._id);

  return existing._id;
}

// Used only when a deployment signs someone in before its organisation row exists, so
// the first admin can always get in and rename the organisation in settings. The local
// seed replaces this name and applies the real branding.
const PLACEHOLDER_ORG_NAME = "Organisation";

/**
 * The organisation row, created on first sign-in if it is missing. Convex retries a
 * transaction whose read range another insert changed, so two simultaneous
 * first sign-ins cannot create two organisations.
 */
async function ensureOrg(ctx: MutationCtx): Promise<Id<"organizations">> {
  const org = await getOrganization(ctx);

  if (org) return org._id;

  return await ctx.db.insert("organizations", {
    name: PLACEHOLDER_ORG_NAME,
    timeZone: DEFAULT_TIME_ZONE,
    updatedAt: Date.now(),
  });
}

/**
 * The first person to sign in becomes the admin. Patching the organisation row
 * makes two simultaneous first sign-ins retry: the retry sees the admin that
 * landed first and does not insert a second.
 */
async function grantFirstAdmin(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
  const orgId = await ensureOrg(ctx);

  const activeAdmin = await ctx.db
    .query("memberships")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "active"))
    .first();

  if (activeAdmin) return;

  await ctx.db.patch("organizations", orgId, { updatedAt: Date.now() });
  await upsertAdminMembership(ctx, orgId, userId);
}
