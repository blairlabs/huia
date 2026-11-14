import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { LIST_LIMIT } from "@/shared/limits";
import { getOrganization } from "@/convex/lib/auth";

export type PendingUploadRow =
  | { table: "eventImageUploads"; id: Id<"eventImageUploads"> }
  | { table: "orgBrandingUploads"; id: Id<"orgBrandingUploads"> }
  | { table: "userAvatarUploads"; id: Id<"userAvatarUploads"> }
  | { table: "printableSponsorLogoUploads"; id: Id<"printableSponsorLogoUploads"> };

type PendingUploadTable = PendingUploadRow["table"];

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

export async function claimSponsorLogoStorage(
  ctx: MutationCtx,
  {
    orgId,
    eventId,
    templateId,
    storageId,
  }: {
    orgId: Id<"organizations">;
    eventId: Id<"events">;
    templateId: Id<"printableTemplates">;
    storageId: Id<"_storage">;
  },
): Promise<void> {
  const uploads = await ctx.db
    .query("printableSponsorLogoUploads")
    .withIndex("by_template", (q) => q.eq("templateId", templateId))
    .take(LIST_LIMIT);

  if (uploads.some((upload) => upload.claimedStorageId === storageId)) return;

  const now = Date.now();
  await ctx.db.insert("printableSponsorLogoUploads", {
    orgId,
    eventId,
    templateId,
    claimedStorageId: storageId,
    updatedAt: now,
  });
}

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
