import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ActionCtx } from "@/convex/_generated/server";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { memberAction } from "@/convex/lib/functions";
import { casesHandled } from "@/shared/defects";
import { errorLogFields } from "@/shared/error-log-fields";
import {
  imageParseFailureMessage,
  parseImageBytes,
  toExactArrayBuffer,
} from "@/shared/image-bytes";
import type { ImageParseFailure } from "@/shared/image-bytes";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES, LOGO_MAX_BYTES } from "@/shared/limits";
import type { LogFields } from "@/shared/log-line";

const imageSourceValidator = v.union(
  v.object({ kind: v.literal("url"), url: v.string() }),
  v.object({ kind: v.literal("bytes"), data: v.bytes() }),
);

type ImageSource = Infer<typeof imageSourceValidator>;

/** Failure returned when uploaded bytes are not an image Huia accepts; `message` is the copy the MCP agent reads. */
class McpImageRejectedError extends Data.TaggedError("McpImageRejectedError")<{
  readonly operation: "storeSourceImage";
  readonly reason: ImageParseFailure["reason"];
  readonly message: string;
}> {}

/** Failure returned when an image left behind by a failed commit could not be deleted. */
class UncommittedImageDeleteError extends Data.TaggedError("UncommittedImageDeleteError")<{
  readonly operation: "deleteUncommittedImage";
  readonly reason: "StorageDeleteFailed";
  readonly storageId: Id<"_storage">;
  readonly message: string;
  readonly cause: unknown;
}> {}

type ImageStoreCtx = Pick<ActionCtx, "runAction" | "storage">;

const storeSourceImage = Effect.fn("storeSourceImage")(function* (
  ctx: ImageStoreCtx,
  source: ImageSource,
  options: { readonly maxBytes: number; readonly label: string },
): Effect.fn.Return<Id<"_storage">, McpImageRejectedError> {
  if (source.kind === "url") {
    return yield* Effect.promise(() =>
      ctx.runAction(internal.mcpImageFetch.fetchAndStore, {
        url: source.url,
        maxBytes: options.maxBytes,
        label: options.label,
      }),
    );
  }

  const parsed = parseImageBytes(new Uint8Array(source.data), options);

  if (!parsed.ok) {
    return yield* new McpImageRejectedError({
      operation: "storeSourceImage",
      reason: parsed.reason,
      message: imageParseFailureMessage(parsed),
    });
  }

  const { bytes, contentType } = parsed.image;

  return yield* Effect.promise(() =>
    ctx.storage.store(new Blob([toExactArrayBuffer(bytes)], { type: contentType })),
  );
});

function deleteUncommittedImage(
  ctx: Pick<ActionCtx, "storage">,
  storageId: Id<"_storage">,
): Effect.Effect<void> {
  return Effect.tryPromise({
    try: () => ctx.storage.delete(storageId),
    catch: (cause) =>
      new UncommittedImageDeleteError({
        operation: "deleteUncommittedImage",
        reason: "StorageDeleteFailed",
        storageId,
        message: "Could not delete an uncommitted MCP image; the stale upload sweep removes it",
        cause,
      }),
  }).pipe(
    Effect.catchTag("UncommittedImageDeleteError", (error) =>
      Effect.logWarning(error.message, {
        storageId,
        ...errorLogFields(error.cause),
      } satisfies LogFields),
    ),
  );
}

/**
 * Stores `source` and commits its storage ID, deleting the stored image if the commit fails.
 *
 * @returns `null` once committed, or a `ConvexError` for the MCP agent when uploaded bytes are not an accepted image, which is a normal answer.
 * @throws Dies with the rejection when the image download, storage or `commit` rejects.
 */
const storeAndCommitImage = Effect.fn("storeAndCommitImage")(
  function* (
    ctx: ImageStoreCtx,
    source: ImageSource,
    options: { readonly maxBytes: number; readonly label: string },
    commit: (storageId: Id<"_storage">) => Promise<null>,
  ): Effect.fn.Return<null, McpImageRejectedError> {
    const storageId = yield* storeSourceImage(ctx, source, options);

    yield* Effect.promise(() => commit(storageId)).pipe(
      Effect.onError(() => deleteUncommittedImage(ctx, storageId)),
    );

    return null;
  },
  Effect.catch((cause) => Effect.succeed(new ConvexError(cause.message))),
);

/** Upload an Event image from a URL or raw bytes and replace the Event's stored image, deleting the uploaded blob if committing fails. */
export const setEventImage = memberAction({
  permission: "events:manage",
  args: { eventId: v.id("events"), source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { eventId, source }): Promise<null> =>
    await runConvexAction(
      Effect.promise(() => ctx.runQuery(internal.events.images.assertEditable, { eventId })).pipe(
        Effect.andThen(
          storeAndCommitImage(
            ctx,
            source,
            { maxBytes: EVENT_IMAGE_MAX_BYTES, label: "Event image" },
            (storageId) =>
              ctx.runMutation(internal.events.images.commitImageStorage, { eventId, storageId }),
          ),
        ),
      ),
      casesHandled,
    ),
});

/** Upload an Organisation icon from a URL or raw bytes and update Branding, deleting the uploaded blob if committing fails. */
export const setOrganizationIcon = memberAction({
  permission: "org:manage",
  args: { source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { source }): Promise<null> =>
    await runConvexAction(
      storeAndCommitImage(
        ctx,
        source,
        { maxBytes: ICON_MAX_BYTES, label: "Organisation icon" },
        (storageId) =>
          ctx.runMutation(internal.organizations.commitBrandingImageStorage, {
            field: "icon",
            storageId,
          }),
      ),
      casesHandled,
    ),
});

/** Upload an Organisation logo from a URL or raw bytes and update Branding, deleting the uploaded blob if committing fails. */
export const setOrganizationLogo = memberAction({
  permission: "org:manage",
  args: { source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { source }): Promise<null> =>
    await runConvexAction(
      storeAndCommitImage(
        ctx,
        source,
        { maxBytes: LOGO_MAX_BYTES, label: "Organisation logo" },
        (storageId) =>
          ctx.runMutation(internal.organizations.commitBrandingImageStorage, {
            field: "logo",
            storageId,
          }),
      ),
      casesHandled,
    ),
});
