import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { isStorageInUse } from "@/convex/lib/storageReferences";

type EventImage = Pick<Doc<"events">, "bannerStorageId" | "bannerVariants">;

/** Storage ID field names on an `eventImageUploads` row for the primary and responsive variant files. */
export const eventImagePendingSlots = [
  "pendingStorageId",
  "pendingSecondStorageId",
  "pendingThirdStorageId",
] as const;

async function deleteUnusedEventImageStorage(
  ctx: MutationCtx,
  storageIds: (Id<"_storage"> | undefined)[],
) {
  for (const storageId of new Set(storageIds)) {
    if (storageId && !(await isStorageInUse(ctx, storageId))) {
      await ctx.storage.delete(storageId);
    }
  }
}

/** Deletes an Event's banner primary and variant files from storage if no other record references them. */
export async function deleteUnusedEventImage(ctx: MutationCtx, event: EventImage) {
  await deleteUnusedEventImageStorage(ctx, [
    event.bannerStorageId,
    event.bannerVariants?.small?.storageId,
    event.bannerVariants?.medium?.storageId,
  ]);
}

/** Removes a pending Event image upload record and deletes any of its unreferenced storage files. */
export async function deleteEventImageUpload(ctx: MutationCtx, upload: Doc<"eventImageUploads">) {
  await ctx.db.delete("eventImageUploads", upload._id);
  await deleteUnusedEventImageStorage(
    ctx,
    eventImagePendingSlots.map((slot) => upload[slot]),
  );
}

/** Resolves the signed storage URL for an Event's primary banner image, or `null` when none is set. */
export async function eventImageUrl(ctx: QueryCtx, event: EventImage) {
  return event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null;
}

/** Resolves the primary banner URL and responsive `srcset` string for an Event's Public page, with `null` fields when absent. */
export async function publicEventImage(ctx: QueryCtx, event: EventImage) {
  const { bannerVariants } = event;
  const imageUrl = await eventImageUrl(ctx, event);

  if (!bannerVariants || !imageUrl) return { imageUrl, imageSrcSet: null };

  const candidates = await Promise.all(
    [bannerVariants.small, bannerVariants.medium].map(async (candidate) => {
      if (!candidate) return null;

      const url = await ctx.storage.getUrl(candidate.storageId);

      return url && `${url} ${candidate.width}w`;
    }),
  );

  candidates.push(`${imageUrl} ${bannerVariants.primaryWidth}w`);

  return { imageUrl, imageSrcSet: candidates.filter(Boolean).join(", ") };
}
