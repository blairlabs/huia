import { ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";

export const IMAGE_ALLOWED_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);

// The small square mark beside the organisation's name, and the profile photo.
export const ICON_MAX_BYTES = 512 * 1024;

// Print artwork, so it keeps more detail than an icon.
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;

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

// Server-side guard for user-uploaded images. Rejects (and deletes) anything
// that is missing, oversized, or not an allowed image content type so a client
// cannot persist arbitrary files via a signed upload URL.
export async function validateImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: Set<string> = IMAGE_ALLOWED_TYPES,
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
