import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import { captureMemberAudit } from "@/convex/lib/auditLog";
import { requireMemberContext } from "@/convex/lib/auth";
import { memberMutation } from "@/convex/lib/functions";
import { requireEventWithMembership } from "@/convex/lib/events";
import {
  deleteEventImageUpload,
  deleteUnusedEventImage,
  eventImagePendingSlots,
} from "@/convex/lib/eventImages";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import {
  EVENT_IMAGE_MAX_VARIANTS,
  EVENT_IMAGE_MAX_WIDTH,
  eventImageWidths,
} from "@/shared/event-image-widths";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { IMAGE_ALLOWED_TYPES, UPLOADED_IMAGE_NOT_FOUND_MESSAGE } from "@/convex/lib/images";
import {
  EMPTY_IMAGE_MESSAGE,
  imageTooLargeMessage,
  INVALID_IMAGE_TYPE_MESSAGE,
} from "@/shared/image-bytes";

const INVALID_UPLOAD = "Event image upload is not valid for this event. Upload the image again.";
const EVENT_IMAGE_TOO_LARGE_MESSAGE = imageTooLargeMessage("Event image", EVENT_IMAGE_MAX_BYTES);
const uploadArgs = { eventId: v.id("events"), uploadId: v.id("eventImageUploads") };

function validEventImageWidths(widths: number[]) {
  const largest = widths.at(-1);

  if (
    widths.length > EVENT_IMAGE_MAX_VARIANTS ||
    largest === undefined ||
    !Number.isInteger(largest) ||
    largest < 1 ||
    largest > EVENT_IMAGE_MAX_WIDTH
  )
    return false;

  const expected = eventImageWidths(largest);

  return (
    widths.length === expected.length && widths.every((width, index) => width === expected[index])
  );
}

function isCurrentUpload(
  event: Doc<"events">,
  upload: Doc<"eventImageUploads"> | null,
): upload is Doc<"eventImageUploads"> {
  return (
    upload !== null &&
    upload._id === event.imageUploadId &&
    upload.eventId === event._id &&
    upload.orgId === event.orgId
  );
}

async function discardCurrentUpload(ctx: MutationCtx, event: Doc<"events">) {
  if (!event.imageUploadId) return;

  const upload = await ctx.db.get("eventImageUploads", event.imageUploadId);

  if (isCurrentUpload(event, upload)) await deleteEventImageUpload(ctx, upload);
}

/** Discards any pending image upload on an Event, stages a new upload for a single image or responsive WebP widths, and returns signed upload URLs. */
export const generateImageUploadUrl = memberMutation({
  permission: "events:manage",
  audit: false,
  args: { eventId: v.id("events"), widths: v.union(v.array(v.number()), v.null()) },
  handler: async (ctx, { eventId, widths }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    if (widths !== null && !validEventImageWidths(widths)) {
      throw new ConvexError("Invalid event image sizes. Upload the image again.");
    }

    await discardCurrentUpload(ctx, event);

    const now = Date.now();

    const uploadId = await ctx.db.insert("eventImageUploads", {
      orgId: event.orgId,
      eventId,
      widths,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });

    await ctx.db.patch("events", eventId, { imageUploadId: uploadId, updatedAt: now });

    const uploadUrls = await Promise.all(
      Array.from(
        { length: widths?.length ?? 1 },
        async () => await ctx.storage.generateUploadUrl(),
      ),
    );

    return { uploadUrls, uploadId };
  },
});

/**
 * Binds an uploaded storage file to the next open slot of an active, unexpired Event image upload and refreshes its expiry.
 *
 * @throws {ConvexError} When the upload is not current or has expired, has no open slot, or the file no longer exists or is already in use elsewhere.
 */
export const registerImageStorage = memberMutation({
  permission: "events:manage",
  audit: false,
  args: { ...uploadArgs, storageId: v.id("_storage") },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !isCurrentUpload(event, upload) ||
      upload.widths === undefined ||
      (upload.pendingExpiresAt ?? 0) <= Date.now()
    )
      throw new ConvexError(INVALID_UPLOAD);

    const slot = eventImagePendingSlots
      .slice(0, upload.widths?.length ?? 1)
      .find((field) => !upload[field]);

    if (
      !slot ||
      (await ctx.db.system.get("_storage", storageId)) === null ||
      (await isStorageInUse(ctx, storageId))
    )
      throw new ConvexError(INVALID_UPLOAD);

    const now = Date.now();
    await ctx.db.patch("eventImageUploads", uploadId, {
      [slot]: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

async function registeredEventImageFile(ctx: MutationCtx, storageId: Id<"_storage"> | undefined) {
  if (!storageId)
    throw new ConvexError("Event image upload is incomplete. Upload the image again.");

  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) throw new ConvexError(UPLOADED_IMAGE_NOT_FOUND_MESSAGE);

  if (metadata.size === 0) throw new ConvexError(EMPTY_IMAGE_MESSAGE);

  return { storageId, size: metadata.size, contentType: metadata.contentType };
}

async function registeredEventImage(ctx: MutationCtx, upload: Doc<"eventImageUploads">) {
  if (upload.widths === null) {
    const file = await registeredEventImageFile(ctx, upload.pendingStorageId);

    if (!file.contentType || !IMAGE_ALLOWED_TYPES.has(file.contentType)) {
      throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
    }

    if (file.size > EVENT_IMAGE_MAX_BYTES) throw new ConvexError(EVENT_IMAGE_TOO_LARGE_MESSAGE);

    return { bannerStorageId: file.storageId, bannerVariants: undefined };
  }

  const candidates = [];
  let totalBytes = 0;

  for (const [index, width] of (upload.widths ?? []).entries()) {
    const slot = eventImagePendingSlots[index];

    const { storageId, size, contentType } = await registeredEventImageFile(
      ctx,
      slot && upload[slot],
    );

    if (contentType !== "image/webp")
      throw new ConvexError("Uploaded file must be a WebP image. Upload the image again.");

    totalBytes += size;
    candidates.push({ width, storageId });
  }

  if (totalBytes > EVENT_IMAGE_MAX_BYTES) throw new ConvexError(EVENT_IMAGE_TOO_LARGE_MESSAGE);

  const primary = candidates.pop();

  if (!primary) throw new ConvexError(INVALID_UPLOAD);

  const [small, medium] = candidates;

  return {
    bannerStorageId: primary.storageId,
    bannerVariants: { primaryWidth: primary.width, small, medium },
  };
}

/** Validates and commits a staged Event image upload of at most 4 MB onto the Event and deletes any replaced storage files. */
export const setImage = memberMutation({
  permission: "events:manage",
  audit: { action: "Set event image", table: "events" },
  args: uploadArgs,
  handler: async (ctx, { eventId, uploadId }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (!isCurrentUpload(event, upload) || (upload.pendingExpiresAt ?? 0) <= Date.now()) {
      throw new ConvexError(INVALID_UPLOAD);
    }

    const image = await registeredEventImage(ctx, upload);

    await ctx.db.patch("events", eventId, {
      ...image,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });
    await ctx.db.delete("eventImageUploads", uploadId);
    await deleteUnusedEventImage(ctx, event);
  },
});

/** Cancels and deletes a pending Event image upload if it still matches the Event's active `imageUploadId`. */
export const cleanupImageUpload = memberMutation({
  permission: "events:manage",
  audit: false,
  args: uploadArgs,
  handler: async (ctx, { eventId, uploadId }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    if (event.imageUploadId !== uploadId) return;

    await discardCurrentUpload(ctx, event);
    await ctx.db.patch("events", eventId, { imageUploadId: undefined, updatedAt: Date.now() });
  },
});

/** Internal query verifying that the calling member has `events:manage` permission and access to the target Event. */
export const assertEditable = internalQuery({
  args: { eventId: v.id("events") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const member = await requireMemberContext(ctx, "events:manage", "manage");
    await requireEventWithMembership({ ...ctx, ...member }, eventId);

    return null;
  },
});

/** Internal mutation that validates an uploaded WebP, PNG, or JPEG file of at most 4 MB, sets it as the Event's banner image, and records an audit entry. */
export const commitImageStorage = internalMutation({
  args: { eventId: v.id("events"), storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { eventId, storageId }) => {
    const member = await requireMemberContext(ctx, "events:manage", "manage");

    const { db, commit } = captureMemberAudit(ctx, member, {
      action: "Set event image",
      table: "events",
    });

    const auditedCtx = { ...ctx, ...member, db };
    const event = await requireEventWithMembership(auditedCtx, eventId);
    const file = await registeredEventImageFile(auditedCtx, storageId);

    if (!file.contentType || !IMAGE_ALLOWED_TYPES.has(file.contentType)) {
      throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
    }

    if (file.size > EVENT_IMAGE_MAX_BYTES) throw new ConvexError(EVENT_IMAGE_TOO_LARGE_MESSAGE);

    await discardCurrentUpload(auditedCtx, event);
    await db.patch("events", eventId, {
      bannerStorageId: storageId,
      bannerVariants: undefined,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });
    await deleteUnusedEventImage(auditedCtx, event);
    await commit();

    return null;
  },
});

/** Clears an Event's banner image and any pending image upload, deleting storage files no longer referenced elsewhere. */
export const removeImage = memberMutation({
  permission: "events:manage",
  audit: { action: "Removed event image", table: "events" },
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    await discardCurrentUpload(ctx, event);
    await ctx.db.patch("events", eventId, {
      bannerStorageId: undefined,
      bannerVariants: undefined,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });
    await deleteUnusedEventImage(ctx, event);
  },
});
