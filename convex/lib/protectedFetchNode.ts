"use node";

import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { ClientMetadataResult } from "@/convex/lib/oauthClientMetadata";
import {
  EMPTY_IMAGE_MESSAGE,
  IMAGE_ACCEPT_HEADER,
  INVALID_IMAGE_TYPE_MESSAGE,
  imageTooLargeMessage,
  isAllowedImageResponseContentType,
  parseHttpsImageUrl,
  parseImageBytes,
  type ParsedImage,
} from "@/shared/image-bytes";

export const IMAGE_FETCH_TIMEOUT_MS = 15_000;

export const RESPONSE_TOO_LARGE_ERROR_CODE = "ERR_PROTECTED_FETCH_TOO_LARGE";

export const FETCH_TIMEOUT_ERROR_CODE = "ERR_PROTECTED_FETCH_TIMEOUT";

export type ProtectedHttpsFetchOptions = {
  readonly url: string;
  readonly method: "GET" | "HEAD";
  readonly headers: readonly { readonly name: string; readonly value: string }[];
  readonly maxBytes: number;
  readonly resolveMaxBytes?: (response: Response) => number;
  readonly timeoutMs: number;
  readonly tooLargeMessage?: string;
  readonly readBody?: (response: Response) => boolean;
  readonly fetcher?: ClientMetadataResourceFetch;
};

class ResponseTooLargeError extends Error {
  readonly code = RESPONSE_TOO_LARGE_ERROR_CODE;

  constructor(maxBytes: number, customMessage?: string) {
    super(customMessage ?? `The response is larger than ${maxBytes} bytes`);
    this.name = "ResponseTooLargeError";
  }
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
): Promise<ArrayBuffer | null> {
  const contentLength = parseContentLengthHeader(response.headers.get("content-length"));

  if (contentLength !== null && contentLength > maxBytes) {
    await response.body?.cancel().catch(() => {});

    throw new ResponseTooLargeError(maxBytes, tooLargeMessage);
  }

  const reader = response.body?.getReader();

  if (!reader) return null;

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

      if (done) return concatenateChunks(chunks, size);

      if (size + value.byteLength > maxBytes) {
        await reader.cancel();

        throw new ResponseTooLargeError(maxBytes, tooLargeMessage);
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

export async function protectedHttpsFetch({
  url,
  method,
  headers,
  maxBytes,
  resolveMaxBytes,
  timeoutMs,
  tooLargeMessage,
  readBody,
  fetcher = fetchClientMetadataResource,
}: ProtectedHttpsFetchOptions): Promise<ClientMetadataResult> {
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    const response = await fetcher(url, {
      method,
      headers: headers.map(({ name, value }) => [name, value]),
      signal,
    });

    const shouldReadBody = method !== "HEAD" && (readBody ? readBody(response) : true);
    const effectiveMaxBytes = resolveMaxBytes ? resolveMaxBytes(response) : maxBytes;

    let body: ArrayBuffer | null = null;

    if (shouldReadBody) {
      body = await readCappedBytes(response, effectiveMaxBytes, signal, tooLargeMessage);
    } else {
      await response.body?.cancel().catch(() => {});
    }

    return {
      kind: "response",
      status: response.status,
      headers: [...response.headers].map(([name, value]) => ({ name, value })),
      body,
    };
  } catch (error) {
    const parsedCode = coded.safeParse(error).data?.code ?? null;
    const errorInstance = error instanceof Error ? error : null;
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
    return "Image download timed out";
  }

  if (error.code === "ERR_CIMD_DNS_LOOKUP_LIMIT") {
    return "Too many concurrent image downloads. Try again.";
  }

  if (error.message.includes("public-routable")) {
    return "Image URL must resolve to a public address";
  }

  if (error.message.includes("HTTPS")) return "Image URL must use https";

  if (
    error.message.includes("no DNS addresses") ||
    error.code === "ENOTFOUND" ||
    error.code === "EAI_AGAIN"
  ) {
    return "Could not resolve image URL host";
  }

  return "Could not download image from URL";
}

type SupportedImageContentEncoding = "identity" | "gzip" | "deflate" | "br";

function parseImageContentEncoding(
  headerValue: string | null,
): SupportedImageContentEncoding | null {
  if (headerValue === null) return "identity";

  const trimmed = headerValue.trim().toLowerCase();

  if (trimmed === "" || trimmed === "identity") return "identity";

  if (trimmed === "gzip" || trimmed === "x-gzip") return "gzip";

  if (trimmed === "deflate") return "deflate";

  if (trimmed === "br") return "br";

  return null;
}

function createDecompressor(encoding: Exclude<SupportedImageContentEncoding, "identity">) {
  switch (encoding) {
    case "gzip":
      return createGunzip();
    case "deflate":
      return createInflate();
    case "br":
      return createBrotliDecompress();
  }
}

async function decodeCappedContentEncoding(
  body: ArrayBuffer,
  encoding: SupportedImageContentEncoding,
  options: { readonly maxBytes: number; readonly label: string },
): Promise<Uint8Array> {
  if (encoding === "identity") return new Uint8Array(body);

  return await new Promise<Uint8Array>((resolve, reject) => {
    const stream = createDecompressor(encoding);
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) return;

      settled = true;
      stream.destroy();
      reject(error);
    };

    stream.on("data", (chunk: Uint8Array) => {
      if (settled) return;

      if (totalBytes + chunk.byteLength > options.maxBytes) {
        fail(new ConvexError(imageTooLargeMessage(options.label, options.maxBytes)));

        return;
      }

      chunks.push(new Uint8Array(chunk));
      totalBytes += chunk.byteLength;
    });

    stream.on("end", () => {
      if (settled) return;

      settled = true;
      resolve(new Uint8Array(concatenateChunks(chunks, totalBytes)));
    });

    stream.on("error", () => {
      fail(new ConvexError(INVALID_IMAGE_TYPE_MESSAGE));
    });

    stream.end(new Uint8Array(body));
  });
}

const COMPRESSED_WIRE_OVERHEAD_BYTES = 64 * 1024;

export async function fetchProtectedImage(options: {
  readonly url: string;
  readonly maxBytes: number;
  readonly label: string;
  readonly timeoutMs?: number;
  readonly fetcher?: ClientMetadataResourceFetch;
}): Promise<ParsedImage> {
  const parsedUrl = parseHttpsImageUrl(options.url);

  if (!parsedUrl.ok) throw new ConvexError(parsedUrl.message);

  const result = await protectedHttpsFetch({
    url: parsedUrl.url,
    method: "GET",
    headers: [
      { name: "accept", value: IMAGE_ACCEPT_HEADER },
      { name: "accept-encoding", value: "identity" },
    ],
    maxBytes: options.maxBytes,
    resolveMaxBytes: (response) => {
      const encoding = parseImageContentEncoding(response.headers.get("content-encoding"));

      return encoding && encoding !== "identity"
        ? options.maxBytes + COMPRESSED_WIRE_OVERHEAD_BYTES
        : options.maxBytes;
    },
    timeoutMs: options.timeoutMs ?? IMAGE_FETCH_TIMEOUT_MS,
    readBody: (response) =>
      response.status >= 200 &&
      response.status < 300 &&
      isAllowedImageResponseContentType(response.headers.get("content-type")) &&
      parseImageContentEncoding(response.headers.get("content-encoding")) !== null,
    fetcher: options.fetcher,
  });

  if (result.kind === "error") {
    throw new ConvexError(mapProtectedImageFetchError(result, options));
  }

  if (result.status >= 300 && result.status < 400) {
    throw new ConvexError("Image URL must point directly to the image without redirecting");
  }

  if (result.status < 200 || result.status >= 300) {
    throw new ConvexError(`Image URL returned HTTP ${result.status}`);
  }

  const contentTypeHeader =
    result.headers.find(({ name }) => name.toLowerCase() === "content-type")?.value ?? null;

  if (!isAllowedImageResponseContentType(contentTypeHeader)) {
    throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
  }

  const contentEncodingHeader =
    result.headers.find(({ name }) => name.toLowerCase() === "content-encoding")?.value ?? null;

  const encoding = parseImageContentEncoding(contentEncodingHeader);

  if (!encoding) throw new ConvexError("Image URL used an unsupported Content-Encoding");

  if (result.body === null) throw new ConvexError(EMPTY_IMAGE_MESSAGE);

  const decodedBytes = await decodeCappedContentEncoding(result.body, encoding, {
    maxBytes: options.maxBytes,
    label: options.label,
  });

  const parsedImage = parseImageBytes(decodedBytes, {
    maxBytes: options.maxBytes,
    label: options.label,
  });

  if (!parsedImage.ok) throw new ConvexError(parsedImage.message);

  return parsedImage.image;
}
