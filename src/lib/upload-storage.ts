import type { Id } from "@/convex/_generated/dataModel";

export async function postToUploadUrl(blob: Blob, uploadUrl: string): Promise<Id<"_storage">> {
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!res.ok) throw new Error("Upload failed");
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  return storageId;
}
