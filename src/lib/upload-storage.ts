import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import { asStorageId } from "@/lib/ids";

const uploadResponseSchema = z.object({ storageId: z.string() });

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
