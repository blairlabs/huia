import type { Id } from "@/convex/_generated/dataModel";
import { postToUploadUrl } from "@/lib/upload-storage";

// Uploads a file to Convex storage via a signed URL and returns the storage id.
// The file is sent as-is (no client-side optimisation); the server validates
// content type and size.
export async function uploadImage(
  file: File,
  generateUploadUrl: () => Promise<string>,
): Promise<Id<"_storage">> {
  const uploadUrl = await generateUploadUrl();
  return postToUploadUrl(file, uploadUrl);
}
