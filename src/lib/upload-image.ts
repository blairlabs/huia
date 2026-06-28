import type { Id } from "@/convex/_generated/dataModel";

// Uploads a file to Convex storage via a signed URL and returns the storage id.
// The file is sent as-is (no client-side optimisation); the server validates
// content type and size.
export async function uploadImage(
  file: File,
  generateUploadUrl: () => Promise<string>,
): Promise<Id<"_storage">> {
  const uploadUrl = await generateUploadUrl();
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!res.ok) throw new Error("Upload failed");
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  return storageId;
}
