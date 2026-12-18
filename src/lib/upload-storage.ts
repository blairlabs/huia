import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { asStorageId } from "@/lib/ids";

const uploadResponseSchema = z.object({ storageId: z.string() });

/**
 * Upload a binary blob to a Convex-generated upload URL and validate the returned storage ID.
 *
 * @param blob - File or blob payload whose `type` is sent as `Content-Type`.
 * @param uploadUrl - Presigned upload URL returned by Convex storage.
 * @returns The persisted Convex `_storage` document ID.
 */
export async function postToUploadUrl(blob: Blob, uploadUrl: string): Promise<Id<"_storage">> {
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": blob.type },
    body: blob,
  });

  if (!res.ok) throw new Error("Upload failed");

  const parsed = uploadResponseSchema.safeParse(await res.json());

  if (!parsed.success) throw new Error("Upload response did not include a storage id");

  return asStorageId(parsed.data.storageId);
}
