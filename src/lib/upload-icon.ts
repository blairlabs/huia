import type { Id } from "@/convex/_generated/dataModel";
import { resizeImage } from "@/lib/resize-image";
import { uploadImage } from "@/lib/upload-image";

// Resizes the source image down to the small square org icon, then uploads it to
// Convex storage and patches `iconStorageId`. The full-resolution logo path uses
// `uploadImage` directly (no resize), so it stays a separate helper.
export async function uploadIcon<T>(
  file: File,
  generateUploadUrl: () => Promise<string>,
  commit: (storageId: Id<"_storage">) => Promise<T>,
  rollback?: (storageId: Id<"_storage">) => Promise<unknown>,
): Promise<T> {
  const blob = await resizeImage(file);
  return uploadImage(blob, generateUploadUrl, commit, rollback);
}
