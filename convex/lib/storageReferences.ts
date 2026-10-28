import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getOrganization } from "./auth";

export type PendingUploadRow =
  | { table: "eventImageUploads"; id: Id<"eventImageUploads"> }
  | { table: "orgBrandingUploads"; id: Id<"orgBrandingUploads"> }
  | { table: "userAvatarUploads"; id: Id<"userAvatarUploads"> }
  | { table: "printableSponsorLogoUploads"; id: Id<"printableSponsorLogoUploads"> };

type PendingUploadTable = PendingUploadRow["table"];

/**
 * A reference the caller is allowed to replace: the same pending upload row, or
 * the avatar it is already using. Every other reference still counts as in use.
 */
export type StorageReferenceExclusion =
  | { kind: "pendingUpload"; upload: PendingUploadRow }
  | { kind: "userAvatar"; userId: Id<"users"> };

async function committedStorageUses(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  exclusion: StorageReferenceExclusion | undefined,
): Promise<boolean> {
  const banner = await ctx.db
    .query("events")
    .withIndex("by_banner_storage", (q) => q.eq("bannerStorageId", storageId))
    .first();

  if (banner) return true;

  const avatarUsers = await ctx.db
    .query("users")
    .withIndex("by_avatar_storage", (q) => q.eq("avatarStorageId", storageId))
    .take(2);

  if (
    avatarUsers.some((user) => !(exclusion?.kind === "userAvatar" && exclusion.userId === user._id))
  ) {
    return true;
  }

  const org = await getOrganization(ctx);

  if (org && (org.iconStorageId === storageId || org.logoStorageId === storageId)) return true;

  const sponsor = await ctx.db
    .query("printableSponsorLogoUploads")
    .withIndex("by_claimed_storage", (q) => q.eq("claimedStorageId", storageId))
    .first();

  return sponsor !== null;
}

async function pendingUploadUses(
  ctx: MutationCtx,
  table: PendingUploadTable,
  storageId: Id<"_storage">,
  ignored: PendingUploadRow | undefined,
): Promise<boolean> {
  switch (table) {
    case "eventImageUploads": {
      const rows = await ctx.db
        .query("eventImageUploads")
        .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
        .take(2);

      return rows.some(
        (row) => !(ignored?.table === "eventImageUploads" && ignored.id === row._id),
      );
    }

    case "orgBrandingUploads": {
      const rows = await ctx.db
        .query("orgBrandingUploads")
        .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
        .take(2);

      return rows.some(
        (row) => !(ignored?.table === "orgBrandingUploads" && ignored.id === row._id),
      );
    }

    case "userAvatarUploads": {
      const rows = await ctx.db
        .query("userAvatarUploads")
        .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
        .take(2);

      return rows.some(
        (row) => !(ignored?.table === "userAvatarUploads" && ignored.id === row._id),
      );
    }

    case "printableSponsorLogoUploads": {
      const rows = await ctx.db
        .query("printableSponsorLogoUploads")
        .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
        .take(2);

      return rows.some(
        (row) => !(ignored?.table === "printableSponsorLogoUploads" && ignored.id === row._id),
      );
    }
  }
}

const PENDING_UPLOAD_TABLES: readonly PendingUploadTable[] = [
  "eventImageUploads",
  "orgBrandingUploads",
  "userAvatarUploads",
  "printableSponsorLogoUploads",
];

/**
 * True when a storage id is committed anywhere, or pending on an upload row the
 * caller is not replacing. Callers must check this before claiming an id and
 * before deleting one, so a user who names another file's storage id cannot
 * have it removed.
 */
export async function isStorageInUse(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  exclusion?: StorageReferenceExclusion,
): Promise<boolean> {
  if (await committedStorageUses(ctx, storageId, exclusion)) return true;
  const ignoredPending = exclusion?.kind === "pendingUpload" ? exclusion.upload : undefined;

  for (const table of PENDING_UPLOAD_TABLES) {
    const ignored = ignoredPending?.table === table ? ignoredPending : undefined;

    if (await pendingUploadUses(ctx, table, storageId, ignored)) return true;
  }

  return false;
}
