import { ConvexError } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";

export const IMAGE_ALLOWED_TYPES = new Set(["image/webp", "image/png", "image/jpeg"]);

// Server-side guard for user-uploaded images. Rejects (and deletes) anything
// that is missing, oversized, or not an allowed image content type so a client
// cannot persist arbitrary files via a signed upload URL.
// fallow-ignore-next-line complexity
export async function validateImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: Set<string> = IMAGE_ALLOWED_TYPES,
) {
  const metadata = await ctx.db.system.get(storageId);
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
