import { Data, Effect, Schema } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import { asId } from "@/shared/ids";

const UPLOAD_FAILED = "Upload failed. Try again.";
const MISSING_STORAGE_ID = "Upload response did not include a storage id. Try again.";

const decodeUploadResponse = Schema.decodeUnknownEffect(
  Schema.Struct({ storageId: Schema.String }),
);

/** Failure returned when uploading bytes to Convex storage fails. */
export class UploadStorageFailed extends Data.TaggedError("UploadStorageFailed")<{
  readonly operation: "postToUploadUrl";
  readonly reason: "NetworkFailed" | "ResponseReadFailed" | "Rejected" | "MissingStorageId";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Returns `true` when `cause` is an upload whose POST to Convex storage got no response, so the person should check their connection. */
export function isUploadUnreachable(cause: unknown): boolean {
  return cause instanceof UploadStorageFailed && cause.reason === "NetworkFailed";
}

function storageFailed(reason: UploadStorageFailed["reason"], message: string, cause?: unknown) {
  return new UploadStorageFailed({ operation: "postToUploadUrl", reason, message, cause });
}

/**
 * Upload a binary blob to a Convex-generated upload URL and validate the returned storage ID.
 * Interrupting the program while it waits for the response headers aborts the request.
 *
 * @param blob - File or blob payload whose `type` is sent as `Content-Type`.
 * @param uploadUrl - Presigned upload URL returned by Convex storage.
 * @returns The persisted Convex `_storage` document ID, or fails with `UploadStorageFailed`.
 */
export const postToUploadUrl = Effect.fnUntraced(function* (
  blob: Blob,
  uploadUrl: string,
): Effect.fn.Return<Id<"_storage">, UploadStorageFailed> {
  const response = yield* Effect.tryPromise({
    try: (signal) =>
      fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": blob.type },
        body: blob,
        signal,
      }),
    catch: (cause) => storageFailed("NetworkFailed", UPLOAD_FAILED, cause),
  });

  if (!response.ok) return yield* storageFailed("Rejected", UPLOAD_FAILED);

  const body: unknown = yield* Effect.tryPromise({
    try: () => response.json(),
    catch: (cause) => storageFailed("ResponseReadFailed", MISSING_STORAGE_ID, cause),
  });

  const { storageId } = yield* decodeUploadResponse(body).pipe(
    Effect.mapError((cause) => storageFailed("MissingStorageId", MISSING_STORAGE_ID, cause)),
  );

  return asId<"_storage">(storageId);
});
