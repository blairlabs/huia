// Deterministic placeholder images for the local-development seed: a diagonal
// gradient between two colours with soft rings, encoded as an 8-bit palette
// PNG. Deflate uses stored (uncompressed) blocks, so this needs no zlib and
// runs in the default Convex runtime. Files stay small enough for the
// branding and event image limits at the sizes devSeed.ts uses.

import type { SeedImage } from "./devSeedFixtures";

const PALETTE_SIZE = 256;
const STORED_BLOCK_MAX = 0xffff;

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const value = Number.parseInt(hex.replace("#", ""), 16);

  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;

  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;

  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;

  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);

  return (crc ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;

  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }

  return ((b << 16) | a) >>> 0;
}

function uint32(value: number): Uint8Array {
  return new Uint8Array([value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;

  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typed = concat([new TextEncoder().encode(type), data]);

  return concat([uint32(data.length), typed, uint32(crc32(typed))]);
}

/** A zlib stream of stored deflate blocks. */
function zlibStored(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  let offset = 0;

  do {
    const block = raw.subarray(offset, offset + STORED_BLOCK_MAX);
    offset += block.length;
    const isLast = offset >= raw.length ? 1 : 0;
    const len = block.length;
    parts.push(
      new Uint8Array([isLast, len & 0xff, len >>> 8, ~len & 0xff, (~len >>> 8) & 0xff]),
      block,
    );
  } while (offset < raw.length);

  parts.push(uint32(adler32(raw)));

  return concat(parts);
}

/** Renders `image` at `width` x `height` as PNG bytes. Same input, same bytes. */
export function renderSeedImagePng(
  image: SeedImage,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const from = parseHex(image.from);
  const to = parseHex(image.to);
  const palette = new Uint8Array(PALETTE_SIZE * 3);

  for (let i = 0; i < PALETTE_SIZE; i++) {
    palette.set(mix(from, to, i / (PALETTE_SIZE - 1)), i * 3);
  }

  // Each row is a filter byte (0, none) followed by one palette index per pixel.
  const raw = new Uint8Array((width + 1) * height);
  const cx = width * 0.78;
  const cy = height * 0.3;
  const ringSpacing = Math.max(width, height) / 9;

  for (let y = 0; y < height; y++) {
    const row = y * (width + 1);

    for (let x = 0; x < width; x++) {
      const gradient = (x / width) * 0.65 + (y / height) * 0.35;
      const ring = Math.hypot(x - cx, y - cy) / ringSpacing;
      const glow = (Math.cos(ring * Math.PI * 2) + 1) * 0.06 * Math.max(0, 1 - ring / 6);
      const t = Math.min(1, Math.max(0, gradient + glow));
      raw[row + 1 + x] = Math.round(t * (PALETTE_SIZE - 1));
    }
  }

  const header = concat([uint32(width), uint32(height), new Uint8Array([8, 3, 0, 0, 0])]);

  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("PLTE", palette),
    chunk("IDAT", zlibStored(raw)),
    chunk("IEND", new Uint8Array()),
  ]);
}
