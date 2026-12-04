export type AllowedImageMimeType = "image/webp" | "image/png" | "image/jpeg";

export const ALLOWED_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set<AllowedImageMimeType>([
  "image/webp",
  "image/png",
  "image/jpeg",
]);

export const INVALID_IMAGE_TYPE_MESSAGE = "File must be a WebP, PNG, or JPEG image";

export const EMPTY_IMAGE_MESSAGE = "Uploaded file must be non-empty";

export type ParsedImage = {
  readonly bytes: Uint8Array;
  readonly contentType: AllowedImageMimeType;
};

export type ImageParseResult =
  | { readonly ok: true; readonly image: ParsedImage }
  | { readonly ok: false; readonly message: string };

export type HttpsImageUrlParseResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly message: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const;

const WEBP_RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const;

const WEBP_FORMAT_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const;

const STRICT_BASE64_PATTERN = /^[a-z0-9+/]+={0,2}$/i;

const IMAGE_ACCEPT_HEADER = "image/webp,image/png,image/jpeg";

export { IMAGE_ACCEPT_HEADER };

export function formatImageByteLimit(maxBytes: number): string {
  if (maxBytes >= 1024 * 1024 && maxBytes % (1024 * 1024) === 0) {
    return `${maxBytes / (1024 * 1024)} MB`;
  }

  return `${Math.round(maxBytes / 1024)} KB`;
}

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

function fourCcAt(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );
}

function isValidPngBitDepth(colorType: number, bitDepth: number): boolean {
  switch (colorType) {
    case 0:
      return (
        bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8 || bitDepth === 16
      );
    case 2:
    case 4:
    case 6:
      return bitDepth === 8 || bitDepth === 16;
    case 3:
      return bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8;
    default:
      return false;
  }
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let value = n;

    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 0 ? value >>> 1 : 0xedb88320 ^ (value >>> 1);
    }

    table[n] = value >>> 0;
  }

  return table;
})();

function pngChunkCrc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;

  for (let index = start; index < end; index += 1) {
    crc = (PNG_CRC_TABLE[(crc ^ (bytes[index] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function isValidZlibHeader(cmf: number, flg: number): boolean {
  return (cmf & 0x0f) === 8 && cmf >> 4 <= 7 && ((cmf << 8) | flg) % 31 === 0;
}

function isValidPngStructure(bytes: Uint8Array): boolean {
  if (!matchesBytesAt(bytes, 0, PNG_SIGNATURE)) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset: number = PNG_SIGNATURE.length;
  let sawIhdr = false;
  let ihdrColorType = -1;
  let ihdrBitDepth = 0;
  let sawPlte = false;
  let sawIdat = false;
  let idatTotalBytes = 0;
  const idatPrefix: number[] = [];

  while (offset < bytes.byteLength) {
    if (offset + 12 > bytes.byteLength) return false;

    const length = view.getUint32(offset, false);

    if (length > 0x7fffffff) return false;

    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;

    if (chunkEnd > bytes.byteLength) return false;

    const storedCrc = view.getUint32(dataEnd, false);

    if (pngChunkCrc32(bytes, offset + 4, dataEnd) !== storedCrc) return false;

    const chunkType = fourCcAt(bytes, offset + 4);

    if (chunkType === "IHDR") {
      if (offset !== PNG_SIGNATURE.length || length !== 13) return false;

      const width = view.getUint32(dataStart, false);
      const height = view.getUint32(dataStart + 4, false);
      const bitDepth = bytes[dataStart + 8] ?? 0;
      const colorType = bytes[dataStart + 9] ?? 255;
      const compression = bytes[dataStart + 10] ?? 255;
      const filter = bytes[dataStart + 11] ?? 255;
      const interlace = bytes[dataStart + 12] ?? 255;

      if (
        width === 0 ||
        width > 0x7fffffff ||
        height === 0 ||
        height > 0x7fffffff ||
        !isValidPngBitDepth(colorType, bitDepth) ||
        compression !== 0 ||
        filter !== 0 ||
        (interlace !== 0 && interlace !== 1)
      ) {
        return false;
      }

      sawIhdr = true;
      ihdrColorType = colorType;
      ihdrBitDepth = bitDepth;
    } else if (!sawIhdr) {
      return false;
    } else if (chunkType === "PLTE") {
      if (sawIdat || sawPlte || length < 3 || length % 3 !== 0) return false;

      if (ihdrColorType === 3 && length > 3 * (1 << ihdrBitDepth)) return false;

      if (length > 768) return false;

      sawPlte = true;
    } else if (chunkType === "IDAT") {
      if (ihdrColorType === 3 && !sawPlte) return false;

      sawIdat = true;
      idatTotalBytes += length;

      for (let index = dataStart; index < dataEnd && idatPrefix.length < 2; index += 1) {
        idatPrefix.push(bytes[index] ?? 0);
      }
    } else if (chunkType === "IEND") {
      return (
        length === 0 &&
        (ihdrColorType !== 3 || sawPlte) &&
        idatTotalBytes >= 7 &&
        idatPrefix.length === 2 &&
        isValidZlibHeader(idatPrefix[0] ?? 0, idatPrefix[1] ?? 0) &&
        chunkEnd === bytes.byteLength
      );
    }

    offset = chunkEnd;
  }

  return false;
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function scanJpegEntropyData(bytes: Uint8Array, startOffset: number): number | null {
  let offset = startOffset;

  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const markerStart = offset;

    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1;

    if (offset >= bytes.byteLength) return null;

    const next = bytes[offset] ?? 0;

    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
      offset += 1;
      continue;
    }

    return markerStart;
  }

  return null;
}

function isValidJpegStructure(bytes: Uint8Array): boolean {
  if (!matchesBytesAt(bytes, 0, JPEG_SIGNATURE)) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let sawSof = false;
  let sawSos = false;

  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) return false;

    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1;

    if (offset >= bytes.byteLength) return false;

    const marker = bytes[offset] ?? 0;
    offset += 1;

    if (marker === 0xd9) return sawSof && sawSos;

    if (marker === 0x00 || marker === 0xd8) return false;

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

    if (offset + 2 > bytes.byteLength) return false;

    const segmentLength = view.getUint16(offset, false);

    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) return false;

    if (isJpegSofMarker(marker)) {
      if (segmentLength < 8) return false;

      const height = view.getUint16(offset + 3, false);
      const width = view.getUint16(offset + 5, false);

      if (height === 0 || width === 0) return false;

      sawSof = true;
    }

    if (marker === 0xda) {
      if (segmentLength < 8) return false;

      const componentCount = bytes[offset + 2] ?? 0;

      if (componentCount < 1 || componentCount > 4 || segmentLength !== 6 + 2 * componentCount) {
        return false;
      }

      offset += segmentLength;
      sawSos = true;
      const nextMarker = scanJpegEntropyData(bytes, offset);

      if (nextMarker === null || nextMarker <= offset) return false;

      offset = nextMarker;
      continue;
    }

    offset += segmentLength;
  }

  return false;
}

function isValidVp8Payload(bytes: Uint8Array, view: DataView, dataStart: number, size: number) {
  if (size <= 10) return false;

  const frameTag = bytes[dataStart] ?? 1;

  if ((frameTag & 1) !== 0) return false;

  if (
    bytes[dataStart + 3] !== 0x9d ||
    bytes[dataStart + 4] !== 0x01 ||
    bytes[dataStart + 5] !== 0x2a
  ) {
    return false;
  }

  const width = view.getUint16(dataStart + 6, true) & 0x3fff;
  const height = view.getUint16(dataStart + 8, true) & 0x3fff;

  return width > 0 && height > 0;
}

function isValidVp8lPayload(bytes: Uint8Array, dataStart: number, size: number) {
  return size > 5 && bytes[dataStart] === 0x2f;
}

function isValidAnmfPayload(bytes: Uint8Array, view: DataView, dataStart: number, size: number) {
  if (size <= 16) return false;

  const frameEnd = dataStart + size;
  let subOffset = dataStart + 16;
  let hasFrameImage = false;

  while (subOffset < frameEnd) {
    if (subOffset + 8 > frameEnd) return false;

    const subFourCc = fourCcAt(bytes, subOffset);
    const subSize = view.getUint32(subOffset + 4, true);
    const subDataStart = subOffset + 8;
    const subDataEnd = subDataStart + subSize;

    if (subDataEnd > frameEnd) return false;

    if (subFourCc === "VP8 ") {
      if (!isValidVp8Payload(bytes, view, subDataStart, subSize)) return false;

      hasFrameImage = true;
    } else if (subFourCc === "VP8L") {
      if (!isValidVp8lPayload(bytes, subDataStart, subSize)) return false;

      hasFrameImage = true;
    }

    const paddedSubEnd = subDataEnd + (subSize & 1);
    subOffset = paddedSubEnd <= frameEnd ? paddedSubEnd : subDataEnd;
  }

  return hasFrameImage && subOffset === frameEnd;
}

function isValidWebpStructure(bytes: Uint8Array): boolean {
  if (
    bytes.byteLength < 20 ||
    !matchesBytesAt(bytes, 0, WEBP_RIFF_SIGNATURE) ||
    !matchesBytesAt(bytes, 8, WEBP_FORMAT_SIGNATURE)
  ) {
    return false;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  const containerEnd = 8 + riffSize;

  if (riffSize < 12 || containerEnd > bytes.byteLength || bytes.byteLength - containerEnd > 1) {
    return false;
  }

  let offset = 12;
  let isExtended = false;
  let hasImagePayload = false;

  while (offset < containerEnd) {
    if (offset + 8 > containerEnd) return false;

    const fourCc = fourCcAt(bytes, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;

    if (dataEnd > containerEnd) return false;

    if (offset === 12) {
      if (fourCc === "VP8 ") {
        if (!isValidVp8Payload(bytes, view, dataStart, chunkSize)) return false;

        hasImagePayload = true;
      } else if (fourCc === "VP8L") {
        if (!isValidVp8lPayload(bytes, dataStart, chunkSize)) return false;

        hasImagePayload = true;
      } else if (fourCc === "VP8X") {
        if (chunkSize !== 10) return false;

        isExtended = true;
      } else {
        return false;
      }
    } else if (isExtended) {
      if (fourCc === "VP8 " && isValidVp8Payload(bytes, view, dataStart, chunkSize)) {
        hasImagePayload = true;
      } else if (fourCc === "VP8L" && isValidVp8lPayload(bytes, dataStart, chunkSize)) {
        hasImagePayload = true;
      } else if (fourCc === "ANMF" && isValidAnmfPayload(bytes, view, dataStart, chunkSize)) {
        hasImagePayload = true;
      }
    }

    const paddedEnd = dataEnd + (chunkSize & 1);
    offset = paddedEnd <= containerEnd ? paddedEnd : dataEnd;
  }

  return hasImagePayload && offset === containerEnd;
}

export function detectAllowedImageMimeType(bytes: Uint8Array): AllowedImageMimeType | null {
  if (isValidPngStructure(bytes)) return "image/png";

  if (isValidJpegStructure(bytes)) return "image/jpeg";

  if (isValidWebpStructure(bytes)) return "image/webp";

  return null;
}

export function isAllowedImageResponseContentType(headerValue: string | null): boolean {
  if (headerValue === null) return true;

  const mediaType = headerValue.split(";")[0]?.trim().toLowerCase() ?? "";

  return (
    mediaType === "" ||
    mediaType === "application/octet-stream" ||
    ALLOWED_IMAGE_MIME_TYPES.has(mediaType)
  );
}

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

export function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  return copy.buffer;
}
