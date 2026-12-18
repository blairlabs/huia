import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { getOrganization } from "@/convex/lib/auth";
import { casesHandled } from "@/shared/defects";

/** Reference to a pending-upload tracking row that can be excluded when checking storage usage. */
export type PendingUploadRow =
  | { table: "orgBrandingUploads"; id: Id<"orgBrandingUploads"> }
  | { table: "userAvatarUploads"; id: Id<"userAvatarUploads"> }
  | { table: "badgeSponsorLogoUploads"; id: Id<"badgeSponsorLogoUploads"> };

type PendingUploadTable = PendingUploadRow["table"] | "eventImageUploads";

/** Caller-owned pending upload or user avatar excluded from `isStorageInUse` self-collision checks. */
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

  const [smallBanner, mediumBanner] = await Promise.all([
    ctx.db
      .query("events")
      .withIndex("by_small_banner_storage", (q) =>
        q.eq("bannerVariants.small.storageId", storageId),
      )
      .first(),
    ctx.db
      .query("events")
      .withIndex("by_medium_banner_storage", (q) =>
        q.eq("bannerVariants.medium.storageId", storageId),
      )
      .first(),
  ]);

  if (smallBanner || mediumBanner) return true;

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
    .query("badgeSponsorLogoUploads")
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
      const rows = await Promise.all([
        ctx.db
          .query("eventImageUploads")
          .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
          .first(),
        ctx.db
          .query("eventImageUploads")
          .withIndex("by_pending_second_storage", (q) => q.eq("pendingSecondStorageId", storageId))
          .first(),
        ctx.db
          .query("eventImageUploads")
          .withIndex("by_pending_third_storage", (q) => q.eq("pendingThirdStorageId", storageId))
          .first(),
      ]);

      return rows.some((row) => row !== null);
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

    case "badgeSponsorLogoUploads": {
      const rows = await ctx.db
        .query("badgeSponsorLogoUploads")
        .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
        .take(2);

      return rows.some(
        (row) => !(ignored?.table === "badgeSponsorLogoUploads" && ignored.id === row._id),
      );
    }

    default:
      return casesHandled(table);
  }
}

const PENDING_UPLOAD_TABLES: readonly PendingUploadTable[] = [
  "eventImageUploads",
  "orgBrandingUploads",
  "userAvatarUploads",
  "badgeSponsorLogoUploads",
];

/** Idempotently record that a stored Sponsor logo is claimed by a Badge Template so cleanup preserves it. */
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
    templateId: Id<"badgeTemplates">;
    storageId: Id<"_storage">;
  },
): Promise<void> {
  const claimed = await ctx.db
    .query("badgeSponsorLogoUploads")
    .withIndex("by_template_and_claimed_storage", (q) =>
      q.eq("templateId", templateId).eq("claimedStorageId", storageId),
    )
    .first();

  if (claimed) return;

  const now = Date.now();
  await ctx.db.insert("badgeSponsorLogoUploads", {
    orgId,
    eventId,
    templateId,
    claimedStorageId: storageId,
    updatedAt: now,
  });
}

/** Report whether a storage object is referenced by any committed Event, user, Organisation, Sponsor, or pending upload row other than `exclusion`. */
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
