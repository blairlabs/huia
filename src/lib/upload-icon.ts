import type { Id } from "@/convex/_generated/dataModel";
import { resizeImage } from "@/lib/resize-image";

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
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!res.ok) throw new Error("Upload failed");
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  try {
    await updateBranding({ orgId, iconStorageId: storageId });
  } catch (err) {
    await cleanupUpload?.({ orgId, storageId }).catch(() => undefined);
    throw err;
  }
}
