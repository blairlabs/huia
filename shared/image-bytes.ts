/** Canonical MIME types returned when image bytes match a supported signature. */
export type AllowedImageMimeType = "image/webp" | "image/png" | "image/jpeg";

/** Exact lowercase MIME types accepted for image declarations, without header parameters. */
export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set<AllowedImageMimeType>([
  "image/webp",
  "image/png",
  "image/jpeg",
]);

/** Shared validation message for unsupported image declarations or unrecognised byte signatures. */
export const INVALID_IMAGE_TYPE_MESSAGE = "File must be a WebP, PNG, or JPEG image";

/** Shared validation message for empty uploads or empty base64 payloads. */
export const EMPTY_IMAGE_MESSAGE = "Uploaded file must be non-empty";

/** Image bytes paired with a MIME type inferred from their signature rather than client metadata. */
export type ParsedImage = {
  readonly bytes: Uint8Array;
  readonly contentType: AllowedImageMimeType;
};

/** Byte or base64 validation result with a displayable message on failure, not a guarantee the image decodes. */
export type ImageParseResult =
  | { readonly ok: true; readonly image: ParsedImage }
  | { readonly ok: false; readonly message: string };

/** URL validation result with a normalised URL on success or a displayable message on failure. */
export type HttpsImageUrlParseResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly message: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;

const WEBP_RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const;

const WEBP_FORMAT_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const;

const STRICT_BASE64_PATTERN = /^[a-z0-9+/]+={0,2}$/i;

/** HTTP Accept header value for fetching remote images in supported formats. */
const IMAGE_ACCEPT_HEADER = "image/webp,image/png,image/jpeg";

export { IMAGE_ACCEPT_HEADER };

/** Displays bytes as MB for whole binary megabytes and as rounded binary KB otherwise. */
export function formatImageByteLimit(maxBytes: number): string {
  if (maxBytes >= 1024 * 1024 && maxBytes % (1024 * 1024) === 0) {
    return `${maxBytes / (1024 * 1024)} MB`;
  }

  return `${Math.round(maxBytes / 1024)} KB`;
}

/** Builds the display message for an image exceeding its byte cap, prefixed with the caller's upload label. */
export function imageTooLargeMessage(label: string, maxBytes: number): string {
  return `${label} must be under ${formatImageByteLimit(maxBytes)}`;
}

function matchesBytesAt(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.byteLength < offset + expected.length) return false;

  for (let index = 0; index < expected.length; index += 1) {
    if (bytes[offset + index] !== expected[index]) return false;
  }

  return true;
}

/** Matches a supported image signature without decoding the body, returning null for unknown signatures. */
export function detectAllowedImageMimeType(bytes: Uint8Array): AllowedImageMimeType | null {
  if (matchesBytesAt(bytes, 0, PNG_SIGNATURE)) return "image/png";

  if (matchesBytesAt(bytes, 0, JPEG_SIGNATURE)) return "image/jpeg";

  if (
    matchesBytesAt(bytes, 0, WEBP_RIFF_SIGNATURE) &&
    matchesBytesAt(bytes, 8, WEBP_FORMAT_SIGNATURE)
  ) {
    return "image/webp";
  }

  return null;
}

/** Allows supported response media types, missing or empty headers, and generic octet-stream before byte validation. */
export function isAllowedImageResponseContentType(headerValue: string | null): boolean {
  if (headerValue === null) return true;

  const mediaType = headerValue.split(";")[0]?.trim().toLowerCase() ?? "";

  return (
    mediaType === "" ||
    mediaType === "application/octet-stream" ||
    ALLOWED_IMAGE_MIME_TYPES.has(mediaType)
  );
}

/** Rejects empty input and input above the inclusive byte limit before checking the image signature. */
export function parseImageBytes(
  bytes: Uint8Array,
  options: { readonly maxBytes: number; readonly label: string },
): ImageParseResult {
  if (bytes.byteLength === 0) return { ok: false, message: EMPTY_IMAGE_MESSAGE };

  if (bytes.byteLength > options.maxBytes) {
    return { ok: false, message: imageTooLargeMessage(options.label, options.maxBytes) };
  }

  const contentType = detectAllowedImageMimeType(bytes);

  if (!contentType) return { ok: false, message: INVALID_IMAGE_TYPE_MESSAGE };

  return { ok: true, image: { bytes, contentType } };
}

function decodeBase64Bytes(cleaned: string): Uint8Array {
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

/** Checks standard base64 size before decoding. A data URI must declare a supported MIME type or none; bytes determine the result type. */
export function parseBase64Image(
  input: string,
  options: { readonly maxBytes: number; readonly label: string },
): ImageParseResult {
  const trimmed = input.trim();

  if (trimmed.length === 0) return { ok: false, message: EMPTY_IMAGE_MESSAGE };

  let payload = trimmed;

  if (trimmed.slice(0, 5).toLowerCase() === "data:") {
    const commaIndex = trimmed.indexOf(",");

    if (commaIndex === -1) {
      return { ok: false, message: "Image data URI must be base64-encoded" };
    }

    const parts = trimmed
      .slice(5, commaIndex)
      .split(";")
      .map((part) => part.trim().toLowerCase());

    if (parts.length < 2 || parts.at(-1) !== "base64") {
      return { ok: false, message: "Image data URI must be base64-encoded" };
    }

    const declaredMime = parts[0] ?? "";

    if (declaredMime !== "" && !ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
      return { ok: false, message: INVALID_IMAGE_TYPE_MESSAGE };
    }

    payload = trimmed.slice(commaIndex + 1);
  }

  const cleaned = payload.replaceAll(/[\t\n\r ]+/g, "");

  if (cleaned.length === 0) return { ok: false, message: EMPTY_IMAGE_MESSAGE };

  if (cleaned.length % 4 !== 0 || !STRICT_BASE64_PATTERN.test(cleaned)) {
    return { ok: false, message: "Image base64 data is not valid base64" };
  }

  let padding = 0;

  if (cleaned.endsWith("==")) padding = 2;
  else if (cleaned.endsWith("=")) padding = 1;

  const decodedByteLength = (cleaned.length / 4) * 3 - padding;

  if (decodedByteLength === 0) return { ok: false, message: EMPTY_IMAGE_MESSAGE };

  if (decodedByteLength > options.maxBytes) {
    return { ok: false, message: imageTooLargeMessage(options.label, options.maxBytes) };
  }

  let bytes: Uint8Array;

  try {
    bytes = decodeBase64Bytes(cleaned);
  } catch {
    return { ok: false, message: "Image base64 data is not valid base64" };
  }

  return parseImageBytes(bytes, options);
}

/** Normalises a trimmed, absolute HTTPS URL without embedded credentials; it does not check what the URL serves. */
export function parseHttpsImageUrl(rawUrl: string): HttpsImageUrlParseResult {
  const trimmed = rawUrl.trim();

  if (trimmed.length === 0) return { ok: false, message: "Image URL must be a valid https URL" };

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Image URL must be a valid https URL" };
  }

  if (parsed.protocol !== "https:") return { ok: false, message: "Image URL must use https" };

  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, message: "Image URL must not include credentials" };
  }

  return { ok: true, url: parsed.href };
}

/** Copies only the bytes visible in the view, excluding any prefix or suffix in its backing buffer. */
export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}
