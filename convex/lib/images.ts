import { Data, Match, Result } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  detectAllowedImageMimeType,
  INVALID_IMAGE_TYPE_MESSAGE,
} from "@/shared/image-bytes";
import type { AllowedImageMimeType } from "@/shared/image-bytes";
import { casesHandled } from "@/shared/defects";
import { ICON_MAX_BYTES } from "@/shared/limits";

/** Readonly set of lowercase MIME types accepted for stored image uploads. */
export const IMAGE_ALLOWED_TYPES = ALLOWED_IMAGE_MIME_TYPES;

export { ICON_MAX_BYTES };

const IMAGE_SIGNATURE_BYTES = 12;

async function storedImageMimeType(
  ctx: Pick<MutationCtx, "storage">,
  storageId: Id<"_storage">,
): Promise<AllowedImageMimeType | null> {
  const blob = await ctx.storage.get(storageId);

  if (!blob) return null;

  return detectAllowedImageMimeType(
    new Uint8Array(await blob.slice(0, IMAGE_SIGNATURE_BYTES).arrayBuffer()),
  );
}

/** Resolves a stored image's URL and preview metadata (`alt`, `name`, `contentType`, `sizeBytes`), returning `null` fields when absent. */
export async function imageStoragePreview(
  ctx: QueryCtx,
  storageId: Id<"_storage"> | undefined,
  alt: string,
  name: string,
) {
  if (!storageId) return { url: null, preview: null };

  const [url, metadata] = await Promise.all([
    ctx.storage.getUrl(storageId),
    ctx.db.system.get("_storage", storageId),
  ]);

  return {
    url,
    preview: url
      ? {
          url,
          alt,
          name,
          contentType: metadata?.contentType ?? null,
          sizeBytes: metadata?.size ?? null,
        }
      : null,
  };
}

/** Failure returned when an uploaded image is missing, declares a type that is not allowed, or its bytes do not match its declared type. */
export class ImageStorageRejectedError extends Data.TaggedError("ImageStorageRejectedError")<{
  readonly operation:
    | "validateImageStorage"
    | "validateImageStorageMetadata"
    | "validateImageStorageSignature";
  readonly reason: "FileNotFound" | "TypeNotAllowed" | "SignatureMismatch";
  readonly storageId: Id<"_storage">;
  readonly message: string;
}> {}

/** Failure returned when an uploaded image is larger than the limit for its use. */
export class ImageTooLargeError extends Data.TaggedError("ImageTooLargeError")<{
  readonly operation: "validateImageStorage" | "validateImageStorageMetadata";
  readonly reason: "SizeLimitExceeded";
  readonly storageId: Id<"_storage">;
  readonly sizeBytes: number;
  readonly maxBytes: number;
  readonly message: string;
}> {}

/** Typed failures returned by the stored image validators. */
export type ImageStorageError = ImageStorageRejectedError | ImageTooLargeError;

function rejectedImageMessage(error: ImageStorageRejectedError): string {
  switch (error.reason) {
    case "FileNotFound":
      return "Uploaded file not found";
    case "TypeNotAllowed":
    case "SignatureMismatch":
      return INVALID_IMAGE_TYPE_MESSAGE;
    default:
      return casesHandled(error.reason, "Unknown image rejection reason");
  }
}

/** Translate a rejected image upload into the message shown to the uploader. */
export function imageStorageRejectionMessage(error: ImageStorageError): string {
  return Match.valueTags(error, {
    ImageStorageRejectedError: rejectedImageMessage,
    ImageTooLargeError: (tooLarge) =>
      `Image must be under ${Math.round(tooLarge.maxBytes / 1024)} KB`,
  });
}

function rejectedImage(
  operation: ImageStorageRejectedError["operation"],
  reason: ImageStorageRejectedError["reason"],
  storageId: Id<"_storage">,
): Result.Result<never, ImageStorageRejectedError> {
  return Result.fail(
    new ImageStorageRejectedError({
      operation,
      reason,
      storageId,
      message:
        reason === "FileNotFound"
          ? `The uploaded image ${storageId} was rejected (FileNotFound): it is no longer in storage. Upload the image again.`
          : `The uploaded image ${storageId} was rejected (${reason}). Upload a WebP, PNG or JPEG image and try again.`,
    }),
  );
}

async function checkedImageStorageMetadata(
  ctx: MutationCtx,
  operation: ImageTooLargeError["operation"],
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string>,
): Promise<Result.Result<{ contentType: string }, ImageStorageError>> {
  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) return rejectedImage(operation, "FileNotFound", storageId);

  if (metadata.size > maxBytes) {
    return Result.fail(
      new ImageTooLargeError({
        operation,
        reason: "SizeLimitExceeded",
        storageId,
        sizeBytes: metadata.size,
        maxBytes,
        message: `The uploaded image ${storageId} is ${metadata.size} bytes, over the ${maxBytes} byte limit. Upload a smaller image and try again.`,
      }),
    );
  }

  if (!metadata.contentType || !allowedTypes.has(metadata.contentType)) {
    return rejectedImage(operation, "TypeNotAllowed", storageId);
  }

  return Result.succeed({ contentType: metadata.contentType });
}

/**
 * Verifies that a stored file exists, fits within `maxBytes`, and declares an allowed MIME type.
 *
 * @returns `ImageStorageRejectedError` when the file is missing or its type is not allowed, or `ImageTooLargeError` when it exceeds `maxBytes`. A rejected file is left for the stale upload sweep to delete.
 */
export async function validateImageStorageMetadata(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string> = IMAGE_ALLOWED_TYPES,
): Promise<Result.Result<void, ImageStorageError>> {
  const metadata = await checkedImageStorageMetadata(
    ctx,
    "validateImageStorageMetadata",
    storageId,
    maxBytes,
    allowedTypes,
  );

  return Result.isFailure(metadata) ? Result.fail(metadata.failure) : Result.void;
}

/**
 * Verifies that a stored image's leading magic bytes match its recorded `contentType`.
 *
 * @returns `ImageStorageRejectedError` when the file is missing, has no type, or its bytes do not match its type.
 */
export async function validateImageStorageSignature(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
): Promise<Result.Result<void, ImageStorageRejectedError>> {
  const operation = "validateImageStorageSignature";
  const metadata = await ctx.db.system.get("_storage", storageId);

  if (!metadata) return rejectedImage(operation, "FileNotFound", storageId);

  if (
    !metadata.contentType ||
    (await storedImageMimeType(ctx, storageId)) !== metadata.contentType
  ) {
    return rejectedImage(operation, "SignatureMismatch", storageId);
  }

  return Result.void;
}

/**
 * Validates both storage metadata and leading magic bytes against `maxBytes` and `allowedTypes`.
 *
 * @returns `ImageStorageRejectedError` when the file is missing, its type is not allowed, or its bytes do not match its type, or `ImageTooLargeError` when it exceeds `maxBytes`. A rejected file is left for the stale upload sweep to delete.
 */
export async function validateImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
  allowedTypes: ReadonlySet<string> = IMAGE_ALLOWED_TYPES,
): Promise<Result.Result<void, ImageStorageError>> {
  const operation = "validateImageStorage";

  const metadata = await checkedImageStorageMetadata(
    ctx,
    operation,
    storageId,
    maxBytes,
    allowedTypes,
  );

  if (Result.isFailure(metadata)) return Result.fail(metadata.failure);

  if ((await storedImageMimeType(ctx, storageId)) !== metadata.success.contentType) {
    return rejectedImage(operation, "SignatureMismatch", storageId);
  }

  return Result.void;
}
