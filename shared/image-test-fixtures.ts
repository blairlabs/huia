/** PNG signature for byte checks, not a decodable PNG. */
export const TINY_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** JPEG prefix for signature tests, with no image data to decode. */
export const TINY_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

/** RIFF and WEBP markers at their expected offsets, without a WebP image payload. */
export const TINY_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

/** Builds a PNG signature padded with zeros for byte-limit tests; the total must fit the signature. */
export function createPngOfSize(totalBytes: number): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(new ArrayBuffer(totalBytes));
  output.set(TINY_PNG);

  return output;
}
