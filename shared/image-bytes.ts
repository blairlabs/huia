import { casesHandled } from "@/shared/defects";

/** Canonical MIME types returned when image bytes match a supported signature. */
export type AllowedImageMimeType = "image/webp" | "image/png" | "image/jpeg";

/** Exact lowercase MIME types accepted for image declarations, without header parameters. */
export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set<AllowedImageMimeType>([
  "image/webp",
  "image/png",
  "image/jpeg",
]);

/** Copy for an unsupported image declaration or an unrecognised byte signature. */
export const INVALID_IMAGE_TYPE_MESSAGE = "Use a WebP, PNG or JPEG image.";

/** Copy for an empty upload or an empty base64 payload. */
export const EMPTY_IMAGE_MESSAGE = "The image is empty. Use another image.";

/** Copy for an image URL that does not use https. */
export const HTTPS_IMAGE_URL_MESSAGE = "Use an https image URL.";

/** Image bytes paired with a MIME type inferred from their signature rather than client metadata. */
export type ParsedImage = {
  readonly bytes: Uint8Array;
  readonly contentType: AllowedImageMimeType;
};

/** Why image bytes or base64 were rejected; `message` is a developer diagnostic, and `imageParseFailureMessage` writes the copy. */
export type ImageParseFailure =
  | {
      readonly ok: false;
      readonly reason: "Empty" | "TypeNotAllowed" | "DataUriNotBase64" | "InvalidBase64";
      readonly message: string;
    }
  | {
      readonly ok: false;
      readonly reason: "TooLarge";
      readonly maxBytes: number;
      readonly label: string;
      readonly message: string;
    };

/** Why an image URL was rejected; `message` is a developer diagnostic, and `imageParseFailureMessage` writes the copy. */
export type HttpsImageUrlParseFailure = {
  readonly ok: false;
  readonly reason: "UrlInvalid" | "UrlNotHttps" | "UrlHasCredentials";
  readonly message: string;
};

/** Byte or base64 validation result, not a guarantee the image decodes. */
export type ImageParseResult =
  | { readonly ok: true; readonly image: ParsedImage }
  | ImageParseFailure;

/** URL validation result with a normalised URL on success. */
export type HttpsImageUrlParseResult =
  | { readonly ok: true; readonly url: string }
  | HttpsImageUrlParseFailure;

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

/** Builds the copy for an image exceeding its byte cap, prefixed with the caller's upload label. */
export function imageTooLargeMessage(label: string, maxBytes: number): string {
  return `${label} must be under ${formatImageByteLimit(maxBytes)}. Use a smaller image.`;
}

/** Translates an image bytes, base64 or URL parse failure into the copy shown to the uploader, a person or an MCP agent. */
export function imageParseFailureMessage(
  failure: ImageParseFailure | HttpsImageUrlParseFailure,
): string {
  switch (failure.reason) {
    case "Empty":
      return EMPTY_IMAGE_MESSAGE;
    case "TypeNotAllowed":
      return INVALID_IMAGE_TYPE_MESSAGE;
    case "TooLarge":
      return imageTooLargeMessage(failure.label, failure.maxBytes);
    case "DataUriNotBase64":
      return "The image data URI is not base64-encoded. Send raw base64 or a data URI with ;base64.";
    case "InvalidBase64":
      return "The image data is not valid base64. Check it and try again.";
    case "UrlInvalid":
      return "The image URL is not a valid URL. Check it and try again.";
    case "UrlNotHttps":
      return HTTPS_IMAGE_URL_MESSAGE;
    case "UrlHasCredentials":
      return "Remove the username and password from the image URL.";
    default:
      return casesHandled(failure, "Unknown image parse failure reason");
  }
}

function imageFailure(
  reason: "Empty" | "TypeNotAllowed" | "DataUriNotBase64" | "InvalidBase64",
  message: string,
): ImageParseFailure {
  return { ok: false, reason, message };
}

function imageTooLarge(
  byteLength: number,
  options: { readonly maxBytes: number; readonly label: string },
): ImageParseFailure {
  return {
    ok: false,
    reason: "TooLarge",
    maxBytes: options.maxBytes,
    label: options.label,
    message: `${options.label} is ${byteLength} bytes, over its ${options.maxBytes}-byte limit`,
  };
}

function urlFailure(
  reason: HttpsImageUrlParseFailure["reason"],
  message: string,
): HttpsImageUrlParseFailure {
  return { ok: false, reason, message };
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
  if (bytes.byteLength === 0) return imageFailure("Empty", "Image has no bytes");

  if (bytes.byteLength > options.maxBytes) return imageTooLarge(bytes.byteLength, options);

  const contentType = detectAllowedImageMimeType(bytes);

  if (!contentType) {
    return imageFailure("TypeNotAllowed", "Image bytes match no WebP, PNG or JPEG signature");
  }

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

  if (trimmed.length === 0) return imageFailure("Empty", "Image base64 input is blank");

  let payload = trimmed;

  if (trimmed.slice(0, 5).toLowerCase() === "data:") {
    const commaIndex = trimmed.indexOf(",");

    if (commaIndex === -1) return imageFailure("DataUriNotBase64", "Image data URI has no comma");

    const parts = trimmed
      .slice(5, commaIndex)
      .split(";")
      .map((part) => part.trim().toLowerCase());

    if (parts.length < 2 || parts.at(-1) !== "base64") {
      return imageFailure("DataUriNotBase64", "Image data URI media type does not end in ;base64");
    }

    const declaredMime = parts[0] ?? "";

    if (declaredMime !== "" && !ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
      return imageFailure("TypeNotAllowed", `Image data URI declares ${declaredMime}`);
    }

    payload = trimmed.slice(commaIndex + 1);
  }

  const cleaned = payload.replaceAll(/[\t\n\r ]+/g, "");

  if (cleaned.length === 0) return imageFailure("Empty", "Image base64 payload is blank");

  if (cleaned.length % 4 !== 0 || !STRICT_BASE64_PATTERN.test(cleaned)) {
    return imageFailure("InvalidBase64", "Image base64 has a bad length or character");
  }

  let padding = 0;

  if (cleaned.endsWith("==")) padding = 2;
  else if (cleaned.endsWith("=")) padding = 1;

  const decodedByteLength = (cleaned.length / 4) * 3 - padding;

  if (decodedByteLength === 0) return imageFailure("Empty", "Image base64 decodes to no bytes");

  if (decodedByteLength > options.maxBytes) return imageTooLarge(decodedByteLength, options);

  let bytes: Uint8Array;

  try {
    bytes = decodeBase64Bytes(cleaned);
  } catch {
    return imageFailure("InvalidBase64", "atob rejected the image base64");
  }

  return parseImageBytes(bytes, options);
}

/** Normalises a trimmed, absolute HTTPS URL without embedded credentials; it does not check what the URL serves. */
export function parseHttpsImageUrl(rawUrl: string): HttpsImageUrlParseResult {
  const trimmed = rawUrl.trim();

  if (trimmed.length === 0) return urlFailure("UrlInvalid", "Image URL is blank");

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    return urlFailure("UrlInvalid", "Image URL is not an absolute URL");
  }

  if (parsed.protocol !== "https:") {
    return urlFailure("UrlNotHttps", `Image URL uses ${parsed.protocol}`);
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return urlFailure("UrlHasCredentials", "Image URL has a username or password");
  }

  return { ok: true, url: parsed.href };
}

/** Copies only the bytes visible in the view, excluding any prefix or suffix in its backing buffer. */
export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}
