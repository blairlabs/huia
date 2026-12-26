"use node";

import { ConvexError, v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import type { Id } from "@/convex/_generated/dataModel";
import { internalAction } from "@/convex/_generated/server";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { protectedFetchLayer } from "@/convex/lib/protectedFetch";
import type { ProtectedFetchError } from "@/convex/lib/protectedFetch";
import { fetchProtectedImage } from "@/convex/lib/protectedImageFetch";
import type {
  ImageResponseError,
  ProtectedImageFetchError,
} from "@/convex/lib/protectedImageFetch";
import { casesHandled } from "@/shared/defects";
import {
  INVALID_IMAGE_TYPE_MESSAGE,
  imageParseFailureMessage,
  imageTooLargeMessage,
  toExactArrayBuffer,
} from "@/shared/image-bytes";

function imageRequestFailureMessage(
  { reason }: ProtectedFetchError,
  image: { readonly maxBytes: number; readonly label: string },
): string {
  switch (reason) {
    case "TooLarge":
      return imageTooLargeMessage(image.label, image.maxBytes);
    case "Timeout":
      return "Image download timed out. Try again.";
    case "LookupLimit":
      return "Too many concurrent image downloads. Try again.";
    case "AddressRefused":
      return "Image URL must resolve to a public address. Use an image URL on a public website.";
    case "HostUnresolved":
      return "Could not resolve image URL host. Check the URL and try again.";
    case "Network":
    case "ReadBody":
      return "Could not download image from URL. Check the URL and try again.";
    default:
      return casesHandled(reason, "Unknown protected fetch failure reason");
  }
}

function imageResponseMessage({ reason, status }: ImageResponseError): string {
  switch (reason) {
    case "Redirect":
      return "Image URL must point directly to the image without redirecting";
    case "HttpStatus":
      return `Image URL returned HTTP ${status}. Check the URL and try again.`;
    case "ContentType":
      return INVALID_IMAGE_TYPE_MESSAGE;
    case "ContentEncoding":
      return "Image URL used an unsupported Content-Encoding. Use another image URL.";
    default:
      return casesHandled(reason, "Unknown image response rejection");
  }
}

/** Answers a failed image download with the copy its MCP agent reads. */
export function protectedImageFetchRejection(
  error: ProtectedImageFetchError,
  image: { readonly maxBytes: number; readonly label: string },
): ConvexError<string> {
  return new ConvexError(
    Match.valueTags(error, {
      ProtectedFetchError: (failure) => imageRequestFailureMessage(failure, image),
      ImageRejectedError: ({ failure }) => imageParseFailureMessage(failure),
      ImageResponseError: imageResponseMessage,
    }),
  );
}

/**
 * Download an HTTPS image from a public address, without redirects, within the byte limit and store it in Convex storage, returning its storage ID.
 *
 * @throws {ConvexError} When the URL is unusable, the download fails, or the response is not an accepted image.
 */
export const fetchAndStore = internalAction({
  args: {
    url: v.string(),
    maxBytes: v.number(),
    label: v.string(),
  },
  returns: v.id("_storage"),
  handler: async (ctx, { url, maxBytes, label }): Promise<Id<"_storage">> => {
    const image = await runConvexAction(
      fetchProtectedImage({ url, maxBytes, label }).pipe(
        Effect.provide(protectedFetchLayer),
        Effect.catchTag(["ImageRejectedError", "ImageResponseError"], (error) =>
          Effect.succeed(protectedImageFetchRejection(error, { maxBytes, label })),
        ),
      ),
      (error) => protectedImageFetchRejection(error, { maxBytes, label }),
    );

    return await ctx.storage.store(
      new Blob([toExactArrayBuffer(image.bytes)], { type: image.contentType }),
    );
  },
});
