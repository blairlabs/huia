import type { Id } from "@/convex/_generated/dataModel";
import { resizeImage } from "./resize-image";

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
  await updateBranding({ orgId, iconStorageId: storageId });
}
