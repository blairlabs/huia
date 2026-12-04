import { ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/shared/image-bytes";
import { ICON_MAX_BYTES } from "@/shared/limits";

export const IMAGE_ALLOWED_TYPES = ALLOWED_IMAGE_MIME_TYPES;

export { ICON_MAX_BYTES };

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

export async function validateImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string> = IMAGE_ALLOWED_TYPES,
) {
  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) throw new ConvexError("Uploaded file not found");

  if (metadata.size > maxBytes) {
    await ctx.storage.delete(storageId);
    throw new ConvexError(`Image must be under ${Math.round(maxBytes / 1024)} KB`);
  }

  if (!metadata.contentType || !allowedTypes.has(metadata.contentType)) {
    await ctx.storage.delete(storageId);
    throw new ConvexError("File must be a WebP, PNG, or JPEG image");
  }
}
