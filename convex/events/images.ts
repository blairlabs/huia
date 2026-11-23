import { v, ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { memberMutation } from "@/convex/lib/functions";
import { requireEventEditable } from "@/convex/lib/events";
import { validateImageStorage } from "@/convex/lib/images";
import { LIST_LIMIT, EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { isStorageInUse } from "@/convex/lib/storageReferences";

export const generateImageUploadUrl = memberMutation({
  permission: "events:manage",
  audit: false,
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);
    let uploadId = event.imageUploadId;
    let existing = uploadId ? await ctx.db.get("eventImageUploads", uploadId) : null;
    const validExisting = existing?.eventId === eventId && existing.orgId === event.orgId;

    if (!validExisting) {
      const uploads = await ctx.db
        .query("eventImageUploads")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(LIST_LIMIT);

      existing = uploads.find((upload) => upload.orgId === event.orgId) ?? null;
      await Promise.all(
        uploads
          .filter((upload) => upload._id !== existing?._id)
          .map(async (upload) => {
            if (upload.pendingStorageId) {
              await ctx.storage.delete(upload.pendingStorageId);
            }

            await ctx.db.delete("eventImageUploads", upload._id);
          }),
      );
    }

    if (existing?.pendingStorageId) {
      await ctx.storage.delete(existing.pendingStorageId);
    }

    const now = Date.now();

    if (existing) {
      await ctx.db.patch("eventImageUploads", existing._id, {
        pendingStorageId: undefined,
        pendingExpiresAt: pendingUploadExpiresAt(now),
        updatedAt: now,
      });
      uploadId = existing._id;
    } else {
      uploadId = await ctx.db.insert("eventImageUploads", {
        orgId: event.orgId,
        eventId,
        pendingExpiresAt: pendingUploadExpiresAt(now),
        updatedAt: now,
      });
    }

    await ctx.db.patch("events", eventId, { imageUploadId: uploadId, updatedAt: now });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerImageStorage = memberMutation({
  permission: "events:manage",
  audit: false,
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.orgId !== event.orgId ||
      event.imageUploadId !== uploadId
    ) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    if (await isReferencedBanner(ctx, storageId)) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }

    const now = Date.now();
    await ctx.db.patch("eventImageUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

async function isReferencedBanner(ctx: MutationCtx, storageId: Id<"_storage">): Promise<boolean> {
  const referencing = await ctx.db
    .query("events")
    .withIndex("by_banner_storage", (q) => q.eq("bannerStorageId", storageId))
    .first();

  return referencing !== null;
}

export const setImage = memberMutation({
  permission: "events:manage",
  audit: { action: "Set event image", table: "events" },
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.pendingStorageId !== storageId ||
      event.imageUploadId !== uploadId
    ) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    await validateImageStorage(ctx, storageId, EVENT_IMAGE_MAX_BYTES);
    await ctx.db.patch("events", eventId, {
      bannerStorageId: storageId,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });
    await ctx.db.delete("eventImageUploads", uploadId);

    if (
      event.bannerStorageId &&
      event.bannerStorageId !== storageId &&
      !(await isStorageInUse(ctx, event.bannerStorageId))
    ) {
      await ctx.storage.delete(event.bannerStorageId);
    }
  },
});

export const cleanupImageUpload = memberMutation({
  permission: "events:manage",
  audit: false,
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (event.bannerStorageId === storageId) return;
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.pendingStorageId !== storageId ||
      event.imageUploadId !== uploadId
    ) {
      return;
    }

    await ctx.storage.delete(storageId);
    await ctx.db.patch("eventImageUploads", uploadId, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const removeImage = memberMutation({
  permission: "events:manage",
  audit: { action: "Removed event image", table: "events" },
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (event.imageUploadId) {
      const upload = await ctx.db.get("eventImageUploads", event.imageUploadId);

      if (upload?.eventId === eventId && upload.pendingStorageId) {
        await ctx.storage.delete(upload.pendingStorageId);
      }

      if (upload?.eventId === eventId) {
        await ctx.db.delete("eventImageUploads", upload._id);
      }
    }

    await ctx.db.patch("events", eventId, {
      bannerStorageId: undefined,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });

    if (event.bannerStorageId && !(await isStorageInUse(ctx, event.bannerStorageId))) {
      await ctx.storage.delete(event.bannerStorageId);
    }
  },
});
