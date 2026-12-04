import { ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  detectAllowedImageMimeType,
  INVALID_IMAGE_TYPE_MESSAGE,
  type AllowedImageMimeType,
} from "@/shared/image-bytes";
import { ICON_MAX_BYTES } from "@/shared/limits";

export const IMAGE_ALLOWED_TYPES = ALLOWED_IMAGE_MIME_TYPES;

export { ICON_MAX_BYTES };

const IMAGE_SIGNATURE_BYTES = 12;

async function storedImageMimeType(
  ctx: Pick<MutationCtx, "storage">,
  storageId: Id<"_storage">,
): Promise<AllowedImageMimeType | null> {
  const blob = await ctx.storage.get(storageId);

  if (!blob) return null;

  return detectAllowedImageMimeType(
    new Uint8Array(await blob.slice(0, IMAGE_SIGNATURE_BYTES).arrayBuffer()),
  );
}

export async function imageStoragePreview(
  ctx: QueryCtx,
  storageId: Id<"_storage"> | undefined,
  alt: string,
  name: string,
) {
  if (!storageId) return { url: null, preview: null };

  const [url, metadata] = await Promise.all([
    ctx.storage.getUrl(storageId),
    ctx.db.system.get("_storage", storageId),
  ]);

  return {
    url,
    preview: url
      ? {
          url,
          alt,
          name,
          contentType: metadata?.contentType ?? null,
          sizeBytes: metadata?.size ?? null,
        }
      : null,
  };
}

async function requireImageStorageMetadata(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string>,
) {
  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) throw new ConvexError("Uploaded file not found");

  if (metadata.size > maxBytes) {
    await ctx.storage.delete(storageId);
    throw new ConvexError(`Image must be under ${Math.round(maxBytes / 1024)} KB`);
  }

  if (!metadata.contentType || !allowedTypes.has(metadata.contentType)) {
    await ctx.storage.delete(storageId);
    throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
  }

  return metadata;
}

export async function validateImageStorageMetadata(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string> = IMAGE_ALLOWED_TYPES,
) {
  await requireImageStorageMetadata(ctx, storageId, maxBytes, allowedTypes);
}

export async function validateImageStorageSignature(ctx: MutationCtx, storageId: Id<"_storage">) {
  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) throw new ConvexError("Uploaded file not found");

  if (
    !metadata.contentType ||
    (await storedImageMimeType(ctx, storageId)) !== metadata.contentType
  ) {
    throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
  }
}

export async function validateImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string> = IMAGE_ALLOWED_TYPES,
) {
  const metadata = await requireImageStorageMetadata(ctx, storageId, maxBytes, allowedTypes);

  if ((await storedImageMimeType(ctx, storageId)) !== metadata.contentType) {
    await ctx.storage.delete(storageId);
    throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
  }
}
