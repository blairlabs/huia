import { describe, expect, it } from "vite-plus/test";
import {
  HEADER_ONLY_ANMF_WEBP,
  HEADER_ONLY_VP8L_WEBP,
  HEADER_ONLY_VP8_WEBP,
  makeIndexedPngWithoutPlte,
  makeValidPngOfSize,
  MISSING_SCAN_HEADER_JPEG,
  VALID_1X1_JPEG,
  VALID_1X1_PNG,
  VALID_1X1_WEBP,
} from "@/shared/image-test-fixtures";
import {
  detectAllowedImageMimeType,
  EMPTY_IMAGE_MESSAGE,
  formatImageByteLimit,
  INVALID_IMAGE_TYPE_MESSAGE,
  isAllowedImageResponseContentType,
  parseBase64Image,
  parseHttpsImageUrl,
  parseImageBytes,
  toExactArrayBuffer,
} from "@/shared/image-bytes";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES, LOGO_MAX_BYTES } from "@/shared/limits";

const TINY_GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

describe("image-bytes", () => {
  it("detects structurally valid PNG, JPEG, and WebP images and rejects truncated or unsupported inputs", () => {
    expect(detectAllowedImageMimeType(VALID_1X1_PNG)).toBe("image/png");
    expect(detectAllowedImageMimeType(VALID_1X1_JPEG)).toBe("image/jpeg");
    expect(detectAllowedImageMimeType(VALID_1X1_WEBP)).toBe("image/webp");
    expect(detectAllowedImageMimeType(TINY_GIF)).toBeNull();
    expect(detectAllowedImageMimeType(new TextEncoder().encode("<svg></svg>"))).toBeNull();
    expect(detectAllowedImageMimeType(VALID_1X1_PNG.subarray(0, 16))).toBeNull();
    expect(
      detectAllowedImageMimeType(VALID_1X1_PNG.subarray(0, VALID_1X1_PNG.byteLength - 1)),
    ).toBeNull();
    expect(
      detectAllowedImageMimeType(VALID_1X1_JPEG.subarray(0, VALID_1X1_JPEG.byteLength - 2)),
    ).toBeNull();
    expect(detectAllowedImageMimeType(VALID_1X1_JPEG.subarray(0, 10))).toBeNull();
    expect(
      detectAllowedImageMimeType(VALID_1X1_WEBP.subarray(0, VALID_1X1_WEBP.byteLength - 1)),
    ).toBeNull();
    expect(detectAllowedImageMimeType(VALID_1X1_WEBP.subarray(0, 16))).toBeNull();
    expect(detectAllowedImageMimeType(HEADER_ONLY_ANMF_WEBP)).toBeNull();
    expect(detectAllowedImageMimeType(HEADER_ONLY_VP8L_WEBP)).toBeNull();
    expect(detectAllowedImageMimeType(HEADER_ONLY_VP8_WEBP)).toBeNull();
    expect(detectAllowedImageMimeType(MISSING_SCAN_HEADER_JPEG)).toBeNull();
    expect(detectAllowedImageMimeType(makeIndexedPngWithoutPlte())).toBeNull();

    const badCrcPng = new Uint8Array(VALID_1X1_PNG);
    badCrcPng[badCrcPng.byteLength - 1] = (badCrcPng[badCrcPng.byteLength - 1] ?? 0) ^ 0xff;
    expect(detectAllowedImageMimeType(badCrcPng)).toBeNull();

    const zlibHeaderOnlyPng = new Uint8Array([
      ...VALID_1X1_PNG.subarray(0, 33),
      0x00,
      0x00,
      0x00,
      0x02,
      0x49,
      0x44,
      0x41,
      0x54,
      0x78,
      0x9c,
      0x62,
      0xa4,
      0x91,
      0x2b,
      ...VALID_1X1_PNG.subarray(VALID_1X1_PNG.byteLength - 12),
    ]);

    expect(detectAllowedImageMimeType(zlibHeaderOnlyPng)).toBeNull();
  });

  it("parses raw base64, whitespace-wrapped base64, and base64 data URIs", () => {
    const raw = parseBase64Image(toBase64(VALID_1X1_PNG), {
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
    });

    expect(raw).toEqual({
      ok: true,
      image: { contentType: "image/png", bytes: VALID_1X1_PNG },
    });

    const wrapped = parseBase64Image(
      `  ${toBase64(VALID_1X1_JPEG).slice(0, 8)}\n${toBase64(VALID_1X1_JPEG).slice(8)}  `,
      {
        maxBytes: EVENT_IMAGE_MAX_BYTES,
        label: "Event image",
      },
    );

    expect(wrapped).toEqual({
      ok: true,
      image: { contentType: "image/jpeg", bytes: VALID_1X1_JPEG },
    });

    const dataUri = parseBase64Image(
      `data:image/webp;charset=utf-8;base64,${toBase64(VALID_1X1_WEBP)}`,
      {
        maxBytes: LOGO_MAX_BYTES,
        label: "Organisation logo",
      },
    );

    expect(dataUri).toEqual({
      ok: true,
      image: { contentType: "image/webp", bytes: VALID_1X1_WEBP },
    });
  });

  it("rejects empty, malformed, disallowed, truncated, spoofed, and oversized base64 images", () => {
    expect(parseBase64Image("   ", { maxBytes: ICON_MAX_BYTES, label: "Icon" })).toEqual({
      ok: false,
      message: EMPTY_IMAGE_MESSAGE,
    });

    expect(
      parseBase64Image("not!valid!base64", { maxBytes: ICON_MAX_BYTES, label: "Icon" }),
    ).toEqual({
      ok: false,
      message: "Image base64 data is not valid base64",
    });

    expect(
      parseBase64Image(`data:image/png,${toBase64(VALID_1X1_PNG)}`, {
        maxBytes: ICON_MAX_BYTES,
        label: "Icon",
      }),
    ).toEqual({
      ok: false,
      message: "Image data URI must be base64-encoded",
    });

    expect(
      parseBase64Image(`data:image/gif;base64,${toBase64(VALID_1X1_PNG)}`, {
        maxBytes: ICON_MAX_BYTES,
        label: "Icon",
      }),
    ).toEqual({
      ok: false,
      message: INVALID_IMAGE_TYPE_MESSAGE,
    });

    expect(
      parseBase64Image(`data:image/png;base64,${toBase64(new TextEncoder().encode("<svg/>"))}`, {
        maxBytes: ICON_MAX_BYTES,
        label: "Icon",
      }),
    ).toEqual({
      ok: false,
      message: INVALID_IMAGE_TYPE_MESSAGE,
    });

    expect(
      parseBase64Image(toBase64(VALID_1X1_PNG.subarray(0, 16)), {
        maxBytes: ICON_MAX_BYTES,
        label: "Icon",
      }),
    ).toEqual({
      ok: false,
      message: INVALID_IMAGE_TYPE_MESSAGE,
    });

    const atIconLimit = parseImageBytes(makeValidPngOfSize(ICON_MAX_BYTES), {
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
    });

    expect(atIconLimit.ok).toBe(true);

    const overIconLimit = parseBase64Image(toBase64(makeValidPngOfSize(ICON_MAX_BYTES + 1)), {
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
    });

    expect(overIconLimit).toEqual({
      ok: false,
      message: "Organisation icon must be under 512 KB",
    });

    const atEventLimit = parseImageBytes(makeValidPngOfSize(EVENT_IMAGE_MAX_BYTES), {
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
    });

    expect(atEventLimit.ok).toBe(true);

    const overEventLimit = parseImageBytes(makeValidPngOfSize(EVENT_IMAGE_MAX_BYTES + 1), {
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
    });

    expect(overEventLimit).toEqual({
      ok: false,
      message: "Event image must be under 4 MB",
    });
  });

  it("validates https image URLs, response content-types, byte formatting, and exact buffers", () => {
    expect(parseHttpsImageUrl(" https://cdn.example.com/banner.webp ")).toEqual({
      ok: true,
      url: "https://cdn.example.com/banner.webp",
    });
    expect(parseHttpsImageUrl("http://cdn.example.com/banner.webp")).toEqual({
      ok: false,
      message: "Image URL must use https",
    });
    const withCredentials = new URL("https://cdn.example.com/banner.webp");
    withCredentials.username = "reader";
    withCredentials.password = "demo";

    expect(parseHttpsImageUrl(withCredentials.href)).toEqual({
      ok: false,
      message: "Image URL must not include credentials",
    });
    expect(parseHttpsImageUrl("not a url")).toEqual({
      ok: false,
      message: "Image URL must be a valid https URL",
    });

    expect(isAllowedImageResponseContentType("image/webp")).toBe(true);
    expect(isAllowedImageResponseContentType("image/png; charset=binary")).toBe(true);
    expect(isAllowedImageResponseContentType("application/octet-stream")).toBe(true);
    expect(isAllowedImageResponseContentType(null)).toBe(true);
    expect(isAllowedImageResponseContentType("image/svg+xml")).toBe(false);
    expect(isAllowedImageResponseContentType("image/gif")).toBe(false);
    expect(isAllowedImageResponseContentType("text/html; charset=utf-8")).toBe(false);

    expect(formatImageByteLimit(ICON_MAX_BYTES)).toBe("512 KB");
    expect(formatImageByteLimit(EVENT_IMAGE_MAX_BYTES)).toBe("4 MB");

    const backing = new Uint8Array(VALID_1X1_JPEG.byteLength + 16);
    backing.set(VALID_1X1_JPEG, 4);
    const view = backing.subarray(4, 4 + VALID_1X1_JPEG.byteLength);
    const exact = toExactArrayBuffer(view);

    expect(exact.byteLength).toBe(VALID_1X1_JPEG.byteLength);
    expect([...new Uint8Array(exact)]).toEqual([...VALID_1X1_JPEG]);
  });
});
