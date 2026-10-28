import type { Id } from "@/convex/_generated/dataModel";
import { asStorageId } from "@/lib/ids";

export async function postToUploadUrl(blob: Blob, uploadUrl: string): Promise<Id<"_storage">> {
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!res.ok) throw new Error("Upload failed");
  const body: unknown = await res.json();
  if (typeof body !== "object" || body === null || !("storageId" in body)) {
    throw new Error("Upload response did not include a storage id");
  }
  const { storageId } = body;
  if (typeof storageId !== "string") throw new Error("Upload response storage id was not a string");
  return asStorageId(storageId);
}
