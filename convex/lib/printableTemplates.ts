import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { isStorageInUse } from "./storageReferences";

export const MAX_PRINTABLE_TEMPLATES = 50;
export const MAX_SPONSOR_UPLOAD_RECORDS = 100;

export async function releaseSponsorLogoStorage(
  ctx: MutationCtx,
  eventId: Id<"events">,
  storageIds: Id<"_storage">[],
): Promise<void> {
  if (storageIds.length === 0) return;

  const templates = await ctx.db
    .query("printableTemplates")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(MAX_PRINTABLE_TEMPLATES);

  const usedOnEvent = new Set(
    templates.flatMap((template) => template.sponsorLogos.map((logo) => logo.storageId)),
  );

  await Promise.all(
    [...new Set(storageIds)].map(async (storageId) => {
      if (usedOnEvent.has(storageId) || (await isStorageInUse(ctx, storageId))) return;

      await ctx.storage.delete(storageId);
    }),
  );
}
