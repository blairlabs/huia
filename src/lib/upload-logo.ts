import type { Id } from "@/convex/_generated/dataModel";
import { resizeImage } from "./resize-image";

export async function uploadLogo(
  file: File,
  generateUploadUrl: () => Promise<string>,
  updateBranding: (args: {
    orgId: Id<"organizations">;
    logoStorageId: Id<"_storage">;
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
  await updateBranding({ orgId, logoStorageId: storageId });
}
