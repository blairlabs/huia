import type { Id } from "@/convex/_generated/dataModel";
import { postToUploadUrl } from "@/lib/upload-storage";

// Uploads a file to Convex storage via a signed URL, runs the follow-up commit,
// and rolls back the blob when the commit fails.
export async function uploadImage<T>(
  blob: Blob | File,
  generateUploadUrl: () => Promise<string>,
  commit: (storageId: Id<"_storage">) => Promise<T>,
  rollback?: (storageId: Id<"_storage">) => Promise<unknown>,
): Promise<T> {
  const uploadUrl = await generateUploadUrl();
  const storageId = await postToUploadUrl(blob, uploadUrl);
  try {
    return await commit(storageId);
  } catch (err) {
    await rollback?.(storageId).catch(() => undefined);
    throw err;
  }
}
