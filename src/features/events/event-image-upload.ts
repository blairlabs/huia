import { Cause, Data, Effect, Match } from "effect";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { SaveFailure } from "@/components/settings/auto-save-state";
import {
  EVENT_IMAGE_CLEANUP_FAILED,
  EVENT_IMAGE_UPLOAD_FAILED,
  eventImageCleanupNotice,
} from "@/features/events/event-image-cleanup";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { tryConvexCall } from "@/lib/convex-refusal";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { getUserErrorMessage } from "@/lib/errors";
import { imageResizeFailureMessage, resizeEventImage } from "@/lib/resize-image";
import type { ImageResizeFailed } from "@/lib/resize-image";
import { toast } from "@/lib/toast";
import { isUploadUnreachable, postToUploadUrl, UploadStorageFailed } from "@/lib/upload-storage";
import { shouldNeverHappen } from "@/shared/defects";

type EventImageUploadId = Id<"eventImageUploads">;

type EventImageUploadArgs = { eventId: Id<"events">; uploadId: EventImageUploadId };

type ImageMutation<F extends FunctionReference<"mutation">> = (
  args: FunctionArgs<F>,
) => Promise<FunctionReturnType<F>>;

/** The `api.events.images` mutations `uploadEventImage` calls, so tests can pass their own. */
export type EventImageUploadCalls = {
  readonly generateUploadUrl: ImageMutation<typeof api.events.images.generateImageUploadUrl>;
  readonly registerImageStorage: ImageMutation<typeof api.events.images.registerImageStorage>;
  readonly setImage: ImageMutation<typeof api.events.images.setImage>;
  readonly cleanupImageUpload: ImageMutation<typeof api.events.images.cleanupImageUpload>;
};

/** Expected failure when Convex refuses a step of an Event image upload with a user-facing error. */
export class EventImageStepRefused extends Data.TaggedError("EventImageStepRefused")<{
  readonly operation: "generateImageUploadUrl" | "registerImageStorage" | "setImage";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Union of expected failures returned by `uploadEventImage`. */
export type EventImageUploadError = ImageResizeFailed | UploadStorageFailed | EventImageStepRefused;

function convexStep<A>(operation: EventImageStepRefused["operation"], call: () => Promise<A>) {
  return tryConvexCall(
    call,
    (cause) =>
      new EventImageStepRefused({
        operation,
        message: `Convex refused ${operation} for the Event image upload`,
        cause,
      }),
  );
}

function uploadFailureMessage(cause: Cause.Cause<UploadStorageFailed | EventImageStepRefused>) {
  const failure = Cause.squash(cause);

  if (failure instanceof EventImageStepRefused)
    return getUserErrorMessage(failure.cause, EVENT_IMAGE_UPLOAD_FAILED);

  if (failure instanceof UploadStorageFailed)
    return isUploadUnreachable(failure) ? CONNECTION_FAILED_MESSAGE : EVENT_IMAGE_UPLOAD_FAILED;

  return getUserErrorMessage(failure, EVENT_IMAGE_UPLOAD_FAILED);
}

/** Removes the partial files of a failed upload; a failed removal is logged, reported, and shown unless it repeats `uploadMessage`. */
function cleanUpFailedUpload(
  calls: EventImageUploadCalls,
  upload: EventImageUploadArgs,
  uploadMessage: string,
) {
  return Effect.tryPromise({
    try: () => calls.cleanupImageUpload(upload),
    catch: (cause) => cause,
  }).pipe(
    Effect.catch((cause) =>
      Effect.sync(() => {
        console.error("Event image upload cleanup failed", { ...upload, cleanupError: cause });
        reportUnexpectedError(cause);

        const notice = eventImageCleanupNotice(
          uploadMessage,
          getUserErrorMessage(cause, EVENT_IMAGE_CLEANUP_FAILED),
        );

        if (notice) toast.error(notice);
      }),
    ),
  );
}

/**
 * Resizes an Event image, uploads each encoded file to storage, registers it, and sets it as the
 * Event's image. Once Convex has issued upload URLs, any failure removes the partial upload: the
 * cleanup is awaited, except after a storage `POST` that could not reach storage, where it runs
 * detached so the failure shows at once.
 *
 * @returns Success once the image is set, or fails with `ImageResizeFailed`, `UploadStorageFailed`,
 * or `EventImageStepRefused`. A Convex rejection that is not user-facing is a defect.
 */
export const uploadEventImage = Effect.fnUntraced(function* (
  calls: EventImageUploadCalls,
  eventId: Id<"events">,
  file: File,
): Effect.fn.Return<void, EventImageUploadError> {
  const encoded = yield* resizeEventImage(file);

  const widths = encoded.kind === "responsive" ? encoded.variants.map(({ width }) => width) : null;

  const blobs =
    encoded.kind === "responsive" ? encoded.variants.map(({ blob }) => blob) : [encoded.file];

  const { uploadId, uploadUrls } = yield* convexStep("generateImageUploadUrl", () =>
    calls.generateUploadUrl({ eventId, widths }),
  );

  const upload = { eventId, uploadId };

  const store = Effect.gen(function* () {
    for (const [index, blob] of blobs.entries()) {
      const uploadUrl = uploadUrls[index] ?? shouldNeverHappen("Missing Event image upload URL");
      const storageId = yield* postToUploadUrl(blob, uploadUrl);

      yield* convexStep("registerImageStorage", () =>
        calls.registerImageStorage({ ...upload, storageId }),
      );
    }

    yield* convexStep("setImage", () => calls.setImage(upload));
  });

  yield* store.pipe(
    Effect.onError((cause) => {
      const cleanup = cleanUpFailedUpload(calls, upload, uploadFailureMessage(cause));

      return isUploadUnreachable(Cause.squash(cause))
        ? Effect.asVoid(Effect.forkDetach(cleanup))
        : cleanup;
    }),
  );
});

/**
 * Translates an `uploadEventImage` failure into the auto-save failure shown to the uploader,
 * keeping the failure as `cause` where auto-save should report it.
 *
 * @throws {ImageResizeFailed} When resizing failed for want of a 2D canvas, which is a defect.
 */
export function eventImageUploadFailure(failure: EventImageUploadError): SaveFailure {
  return Match.valueTags(failure, {
    ImageResizeFailed: (resize): SaveFailure => {
      if (resize.reason === "Canvas") throw resize;

      if (resize.reason === "ReadFailed")
        return { ok: false, message: EVENT_IMAGE_UPLOAD_FAILED, cause: resize };

      return { ok: false, message: imageResizeFailureMessage(resize.operation, resize.reason) };
    },
    UploadStorageFailed: (storage): SaveFailure =>
      isUploadUnreachable(storage)
        ? { ok: false, message: CONNECTION_FAILED_MESSAGE }
        : { ok: false, message: EVENT_IMAGE_UPLOAD_FAILED, cause: storage },
    EventImageStepRefused: (refused): SaveFailure => ({
      ok: false,
      message: getUserErrorMessage(refused.cause, EVENT_IMAGE_UPLOAD_FAILED),
      cause: refused.cause,
    }),
  });
}
