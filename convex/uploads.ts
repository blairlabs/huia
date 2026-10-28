import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { isStorageInUse } from "./lib/storageReferences";

export const PENDING_UPLOAD_TTL_MS = 60 * 60 * 1000;
const SWEEP_BATCH = 50;

export function pendingUploadExpiresAt(now = Date.now()) {
  return now + PENDING_UPLOAD_TTL_MS;
}

async function deleteUncommittedStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage"> | undefined,
  committedStorageIds: Set<Id<"_storage">>,
) {
  if (!storageId || committedStorageIds.has(storageId)) return;
  await ctx.storage.delete(storageId);
}

async function sweepEventImageUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("eventImageUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const event = await ctx.db.get("events", upload.eventId);
    const committedStorageIds = new Set<Id<"_storage">>();

    if (event?.bannerStorageId) committedStorageIds.add(event.bannerStorageId);
    await deleteUncommittedStorage(ctx, upload.pendingStorageId, committedStorageIds);

    if (event?.imageUploadId === upload._id) {
      await ctx.db.patch("events", event._id, { imageUploadId: undefined, updatedAt: now });
    }

    await ctx.db.delete("eventImageUploads", upload._id);
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepOrgBrandingUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("orgBrandingUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const org = await ctx.db.get("organizations", upload.orgId);
    const committedStorageIds = new Set<Id<"_storage">>();

    if (org?.iconStorageId) committedStorageIds.add(org.iconStorageId);

    if (org?.logoStorageId) committedStorageIds.add(org.logoStorageId);
    await deleteUncommittedStorage(ctx, upload.pendingStorageId, committedStorageIds);
    await ctx.db.patch("orgBrandingUploads", upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: now,
    });
  }

  return uploads.length === SWEEP_BATCH;
}

function committedSponsorStorageIds(template: Doc<"printableTemplates"> | null) {
  return new Set(template?.sponsorLogos.map((logo) => logo.storageId) ?? []);
}

async function sweepSponsorLogoUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("printableSponsorLogoUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const template = await ctx.db.get("printableTemplates", upload.templateId);
    await deleteUncommittedStorage(
      ctx,
      upload.pendingStorageId,
      committedSponsorStorageIds(template),
    );

    if (upload.claimedStorageId) {
      await ctx.db.patch("printableSponsorLogoUploads", upload._id, {
        pendingStorageId: undefined,
        pendingExpiresAt: undefined,
        updatedAt: now,
      });
    } else {
      await ctx.db.delete("printableSponsorLogoUploads", upload._id);
    }
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepUserAvatarUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("userAvatarUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    if (upload.pendingStorageId) {
      const inUse = await isStorageInUse(ctx, upload.pendingStorageId, {
        kind: "pendingUpload",
        upload: { table: "userAvatarUploads", id: upload._id },
      });

      if (!inUse) await ctx.storage.delete(upload.pendingStorageId);
    }

    await ctx.db.patch("userAvatarUploads", upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: now,
    });
  }

  return uploads.length === SWEEP_BATCH;
}

export const sweepStaleUploads = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now: requestedNow }) => {
    const now = requestedNow ?? Date.now();

    const needsMore = [
      await sweepEventImageUploads(ctx, now),
      await sweepOrgBrandingUploads(ctx, now),
      await sweepUserAvatarUploads(ctx, now),
      await sweepSponsorLogoUploads(ctx, now),
    ].some(Boolean);

    if (needsMore) {
      await ctx.scheduler.runAfter(0, internal.uploads.sweepStaleUploads, {});
    }
  },
});
