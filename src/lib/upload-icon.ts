import type { Id } from "@/convex/_generated/dataModel";
import { resizeImage } from "@/lib/resize-image";
import { postToUploadUrl } from "@/lib/upload-storage";

// Resizes the source image down to the small square org icon, then uploads it to
// Convex storage and patches `iconStorageId`. The full-resolution logo path uses
// `uploadImage` directly (no resize), so it stays a separate helper.
export async function uploadIcon(
  file: File,
  generateUploadUrl: () => Promise<string>,
  updateBranding: (args: {
    orgId: Id<"organizations">;
    iconStorageId: Id<"_storage">;
  }) => Promise<unknown>,
  orgId: Id<"organizations">,
  cleanupUpload?: (args: {
    orgId: Id<"organizations">;
    storageId: Id<"_storage">;
  }) => Promise<unknown>,
) {
  const blob = await resizeImage(file);
  const uploadUrl = await generateUploadUrl();
  const storageId = await postToUploadUrl(blob, uploadUrl);
  try {
    await updateBranding({ orgId, iconStorageId: storageId });
  } catch (err) {
    await cleanupUpload?.({ orgId, storageId }).catch(() => undefined);
    throw err;
  }
}
