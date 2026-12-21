"use node";

import { Data, Effect } from "effect";
import type { Headers } from "effect/http";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import { ProtectedFetch } from "@/convex/lib/protectedFetch";
import type { ProtectedFetchError } from "@/convex/lib/protectedFetch";
import {
  IMAGE_ACCEPT_HEADER,
  isAllowedImageResponseContentType,
  parseHttpsImageUrl,
  parseImageBytes,
} from "@/shared/image-bytes";
import type {
  HttpsImageUrlParseFailure,
  ImageParseFailure,
  ParsedImage,
} from "@/shared/image-bytes";

/** Default request timeout in milliseconds when fetching a protected remote image. */
const IMAGE_FETCH_TIMEOUT_MS = 15_000;

/** Failure returned when an image URL, or the bytes it served, are not an image Huia accepts. */
export class ImageRejectedError extends Data.TaggedError("ImageRejectedError")<{
  readonly operation: "fetchProtectedImage";
  readonly reason: (ImageParseFailure | HttpsImageUrlParseFailure)["reason"];
  readonly failure: ImageParseFailure | HttpsImageUrlParseFailure;
  readonly message: string;
}> {}

/** Failure returned when an image URL answers with a response whose body is not worth reading. */
export class ImageResponseError extends Data.TaggedError("ImageResponseError")<{
  readonly operation: "fetchProtectedImage";
  readonly reason: "Redirect" | "HttpStatus" | "ContentType" | "ContentEncoding";
  readonly status: number;
  readonly message: string;
}> {}

/** Failures `fetchProtectedImage` can end with. */
export type ProtectedImageFetchError =
  | ProtectedFetchError
  | ImageRejectedError
  | ImageResponseError;

function imageRejected(failure: ImageParseFailure | HttpsImageUrlParseFailure): ImageRejectedError {
  return new ImageRejectedError({
    operation: "fetchProtectedImage",
    reason: failure.reason,
    failure,
    message: failure.message,
  });
}

function isIdentityContentEncoding(headerValue: string | undefined): boolean {
  const normalized = headerValue?.trim().toLowerCase() ?? "";

  return normalized === "" || normalized === "identity";
}

/** Names why a response can't hold an accepted image, or `null` when its body should be read. */
function imageResponseRejection(response: {
  readonly status: number;
  readonly headers: Headers.Headers;
}): ImageResponseError["reason"] | null {
  if (response.status >= 300 && response.status < 400) return "Redirect";

  if (response.status !== 200) return "HttpStatus";

  if (!isAllowedImageResponseContentType(response.headers["content-type"] ?? null)) {
    return "ContentType";
  }

  return isIdentityContentEncoding(response.headers["content-encoding"]) ? null : "ContentEncoding";
}

/**
 * Validates an HTTPS image URL and downloads it through `ProtectedFetch`, without following redirects or accepting compressed encodings.
 *
 * @returns The image with its type read from its bytes, `ImageRejectedError` for an unusable URL or bytes, `ImageResponseError` for an unusable response, or `ProtectedFetchError` when the request fails.
 */
export const fetchProtectedImage = Effect.fn("fetchProtectedImage")(function* (options: {
  readonly url: string;
  readonly maxBytes: number;
  readonly label: string;
  readonly timeoutMs?: number;
}): Effect.fn.Return<ParsedImage, ProtectedImageFetchError, ProtectedFetch> {
  const parsedUrl = parseHttpsImageUrl(options.url);

  if (!parsedUrl.ok) return yield* Effect.fail(imageRejected(parsedUrl));

  const protectedFetch = yield* ProtectedFetch;

  const response = yield* protectedFetch.request({
    url: parsedUrl.url,
    method: "GET",
    headers: {
      accept: IMAGE_ACCEPT_HEADER,
      "accept-encoding": "identity",
      "user-agent": OUTBOUND_USER_AGENT,
    },
    maxBytes: options.maxBytes,
    timeoutMs: options.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS,
    shouldReadBody: (head) => imageResponseRejection(head) === null,
  });

  const rejection = imageResponseRejection(response);

  if (rejection !== null) {
    return yield* Effect.fail(
      new ImageResponseError({
        operation: "fetchProtectedImage",
        reason: rejection,
        status: response.status,
        message: `Image URL answered HTTP ${response.status} with an unusable response (${rejection}).`,
      }),
    );
  }

  const parsedImage = parseImageBytes(response.body ?? new Uint8Array(), {
    maxBytes: options.maxBytes,
    label: options.label,
  });

  if (!parsedImage.ok) return yield* Effect.fail(imageRejected(parsedImage));

  return parsedImage.image;
});
