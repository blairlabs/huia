"use node";

import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { ConvexError } from "convex/values";
import { Data, Result } from "effect";
import { z } from "zod";
import type { ClientMetadataResult } from "@/convex/lib/oauthClientMetadata";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import { fetchProtectedHttpsResource } from "@/convex/lib/protectedHttpsTransport";
import {
  EMPTY_IMAGE_MESSAGE,
  HTTPS_IMAGE_URL_MESSAGE,
  IMAGE_ACCEPT_HEADER,
  INVALID_IMAGE_TYPE_MESSAGE,
  imageParseFailureMessage,
  imageTooLargeMessage,
  isAllowedImageResponseContentType,
  parseHttpsImageUrl,
  parseImageBytes,
} from "@/shared/image-bytes";
import type { ParsedImage } from "@/shared/image-bytes";

/** Default request timeout in milliseconds when fetching a protected remote image. */
export const IMAGE_FETCH_TIMEOUT_MS = 15_000;

/** Error code returned when a protected HTTPS response exceeds `maxBytes`. */
export const RESPONSE_TOO_LARGE_ERROR_CODE = "ERR_PROTECTED_FETCH_TOO_LARGE";

/** Error code returned when a protected HTTPS fetch aborts due to timeout. */
export const FETCH_TIMEOUT_ERROR_CODE = "ERR_PROTECTED_FETCH_TIMEOUT";

/** Options controlling a bounded, timeout-enforced HTTPS fetch via `protectedHttpsFetch`. */
export type ProtectedHttpsFetchOptions = {
  readonly url: string;
  readonly method: "GET" | "HEAD";
  readonly headers: readonly { readonly name: string; readonly value: string }[];
  readonly maxBytes: number;
  readonly timeoutMs: number;
  readonly tooLargeMessage?: string;
  readonly readBody?: (response: Response) => boolean;
  readonly fetcher?: ClientMetadataResourceFetch;
};

class ResponseTooLargeError extends Data.TaggedError("ResponseTooLargeError")<{
  readonly operation: "readCappedBytes";
  readonly reason: "ContentLengthTooLarge" | "BodyTooLarge";
  readonly code: typeof RESPONSE_TOO_LARGE_ERROR_CODE;
  readonly maxBytes: number;
  readonly message: string;
}> {}

function responseTooLarge(
  reason: ResponseTooLargeError["reason"],
  maxBytes: number,
  tooLargeMessage: string | undefined,
): ResponseTooLargeError {
  return new ResponseTooLargeError({
    operation: "readCappedBytes",
    reason,
    code: RESPONSE_TOO_LARGE_ERROR_CODE,
    maxBytes,
    message: tooLargeMessage ?? `The response is larger than ${maxBytes} bytes`,
  });
}

function parseContentLengthHeader(value: string | null): number | null {
  if (value === null) return null;

  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) return null;

  const parsed = Number(trimmed);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

function concatenateChunks(chunks: readonly Uint8Array[], totalBytes: number): ArrayBuffer {
  const combined = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined.buffer;
}

async function readCappedBytes(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
  tooLargeMessage?: string,
): Promise<Result.Result<ArrayBuffer | null, ResponseTooLargeError>> {
  const contentLength = parseContentLengthHeader(response.headers.get("content-length"));

  if (contentLength !== null && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => {});

    return Result.fail(responseTooLarge("ContentLengthTooLarge", maxBytes, tooLargeMessage));
  }

  const reader = response.body?.getReader();

  if (!reader) return Result.succeed(null);

  const chunks: Uint8Array[] = [];
  let size = 0;

  const cancelOnAbort = () => {
    void reader.cancel().catch(() => {});
  };

  signal.addEventListener("abort", cancelOnAbort, { once: true });

  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();

      if (done) return Result.succeed(concatenateChunks(chunks, size));

      if (size + value.byteLength > maxBytes) {
        await reader.cancel();

        return Result.fail(responseTooLarge("BodyTooLarge", maxBytes, tooLargeMessage));
      }

      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    signal.removeEventListener("abort", cancelOnAbort);
  }
}

const coded = z.object({ code: z.string() });

function isTimeoutError(error: Error | null, signal: AbortSignal): boolean {
  if (signal.aborted) return true;

  if (!error) return false;

  return error.name === "TimeoutError" || error.name === "AbortError";
}

/** Fetch an HTTPS resource with timeout and `maxBytes` enforcement, returning response metadata and optional body or a normalised error result. */
export async function protectedHttpsFetch({
  url,
  method,
  headers,
  maxBytes,
  timeoutMs,
  tooLargeMessage,
  readBody,
  fetcher = fetchProtectedHttpsResource,
}: ProtectedHttpsFetchOptions): Promise<ClientMetadataResult> {
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    const response = await fetcher(url, {
      method,
      headers: headers.map(({ name, value }) => [name, value]),
      signal,
    });

    const shouldReadBody = method !== "HEAD" && (readBody ? readBody(response) : true);

    let body: ArrayBuffer | null = null;

    if (shouldReadBody) {
      const read = await readCappedBytes(response, maxBytes, signal, tooLargeMessage);

      if (Result.isFailure(read)) {
        return { kind: "error", message: read.failure.message, code: read.failure.code };
      }

      body = read.success;
    } else {
      await response.body?.cancel().catch(() => {});
    }

    return {
      kind: "response",
      status: response.status,
      headers: [...response.headers].map(([name, value]) => ({ name, value })),
      body,
    };
  } catch (cause) {
    const parsedCode = coded.safeParse(cause).data?.code ?? null;
    const errorInstance = cause instanceof Error ? cause : null;
    const timedOut = isTimeoutError(errorInstance, signal);

    return {
      kind: "error",
      message: errorInstance ? errorInstance.message : "The HTTPS fetch failed",
      code: parsedCode ?? (timedOut ? FETCH_TIMEOUT_ERROR_CODE : null),
    };
  }
}

function mapProtectedImageFetchError(
  error: Extract<ClientMetadataResult, { kind: "error" }>,
  options: { readonly maxBytes: number; readonly label: string },
): string {
  if (error.code === RESPONSE_TOO_LARGE_ERROR_CODE) {
    return imageTooLargeMessage(options.label, options.maxBytes);
  }

  if (
    error.code === FETCH_TIMEOUT_ERROR_CODE ||
    error.code === "ERR_CIMD_REQUEST_ABORTED" ||
    error.code === "ERR_CIMD_DNS_LOOKUP_ABORTED"
  ) {
    return "Image download timed out. Try again.";
  }

  if (error.code === "ERR_CIMD_DNS_LOOKUP_LIMIT") {
    return "Too many concurrent image downloads. Try again.";
  }

  if (error.message.includes("public-routable")) {
    return "Image URL must resolve to a public address. Use an image URL on a public website.";
  }

  if (error.message.includes("HTTPS")) return HTTPS_IMAGE_URL_MESSAGE;

  if (
    error.message.includes("no DNS addresses") ||
    error.code === "ENOTFOUND" ||
    error.code === "EAI_AGAIN"
  ) {
    return "Could not resolve image URL host. Check the URL and try again.";
  }

  return "Could not download image from URL. Check the URL and try again.";
}

function isIdentityContentEncoding(headerValue: string | null): boolean {
  if (headerValue === null) return true;

  const normalized = headerValue.trim().toLowerCase();

  return normalized === "" || normalized === "identity";
}

/** Validate an HTTPS image URL, fetch it without following redirects or compressed encodings, and return verified image bytes; fails with `ConvexError` on invalid input, network failure, or size/type violations. */
export async function fetchProtectedImage(options: {
  readonly url: string;
  readonly maxBytes: number;
  readonly label: string;
  readonly timeoutMs?: number;
  readonly fetcher?: ClientMetadataResourceFetch;
}): Promise<ParsedImage> {
  const parsedUrl = parseHttpsImageUrl(options.url);

  if (!parsedUrl.ok) throw new ConvexError(imageParseFailureMessage(parsedUrl));

  const result = await protectedHttpsFetch({
    url: parsedUrl.url,
    method: "GET",
    headers: [
      { name: "accept", value: IMAGE_ACCEPT_HEADER },
      { name: "accept-encoding", value: "identity" },
      { name: "user-agent", value: OUTBOUND_USER_AGENT },
    ],
    maxBytes: options.maxBytes,
    timeoutMs: options.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS,
    readBody: (response) =>
      response.status === 200 &&
      isAllowedImageResponseContentType(response.headers.get("content-type")) &&
      isIdentityContentEncoding(response.headers.get("content-encoding")),
    fetcher: options.fetcher,
  });

  if (result.kind === "error") {
    throw new ConvexError(mapProtectedImageFetchError(result, options));
  }

  if (result.status >= 300 && result.status < 400) {
    throw new ConvexError("Image URL must point directly to the image without redirecting");
  }

  if (result.status !== 200) {
    throw new ConvexError(`Image URL returned HTTP ${result.status}. Check the URL and try again.`);
  }

  const contentTypeHeader =
    result.headers.find(({ name }) => name.toLowerCase() === "content-type")?.value ?? null;

  if (!isAllowedImageResponseContentType(contentTypeHeader)) {
    throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
  }

  const contentEncodingHeader =
    result.headers.find(({ name }) => name.toLowerCase() === "content-encoding")?.value ?? null;

  if (!isIdentityContentEncoding(contentEncodingHeader)) {
    throw new ConvexError("Image URL used an unsupported Content-Encoding. Use another image URL.");
  }

  if (result.body === null) throw new ConvexError(EMPTY_IMAGE_MESSAGE);

  const parsedImage = parseImageBytes(new Uint8Array(result.body), {
    maxBytes: options.maxBytes,
    label: options.label,
  });

  if (!parsedImage.ok) throw new ConvexError(imageParseFailureMessage(parsedImage));

  return parsedImage.image;
}
