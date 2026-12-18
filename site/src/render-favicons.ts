import { Resvg } from "@resvg/resvg-js";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const LIGHT_BACKGROUND = "#262626";
const LIGHT_FOREGROUND = "#fafafa";
const DARK_BACKGROUND = "#f5f5f5";
const DARK_FOREGROUND = "#262626";
const ICO_SIZES = [16, 32, 48] as const;

const siteRoot = path.resolve(import.meta.dirname, "..");
const repoRoot = path.resolve(siteRoot, "..");

const CALENDAR_PATHS = `    <path d="M8 2v3" />
    <path d="M16 2v3" />
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18" />`;

/** Render the adaptive SVG favicon with light and dark `prefers-color-scheme` styles. */
export function renderFaviconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <style>
    .bg {
      fill: ${LIGHT_BACKGROUND};
    }
    .fg {
      stroke: ${LIGHT_FOREGROUND};
    }
    @media (prefers-color-scheme: dark) {
      .bg {
        fill: ${DARK_BACKGROUND};
      }
      .fg {
        stroke: ${DARK_FOREGROUND};
      }
    }
  </style>
  <rect class="bg" width="24" height="24" rx="8" fill="${LIGHT_BACKGROUND}" />
  <svg
    class="fg"
    x="5"
    y="5"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="${LIGHT_FOREGROUND}"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
${CALENDAR_PATHS}
  </svg>
</svg>
`;
}

function renderRasterSvg(rounded: boolean): string {
  const radiusAttribute = rounded ? ' rx="8"' : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <rect width="24" height="24"${radiusAttribute} fill="${LIGHT_BACKGROUND}" />
  <svg
    x="5"
    y="5"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="${LIGHT_FOREGROUND}"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
${CALENDAR_PATHS}
  </svg>
</svg>
`;
}

function renderPng(size: number, rounded: boolean): Buffer {
  const svg = renderRasterSvg(rounded);

  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng());
}

function encodeIco(frames: ReadonlyArray<{ size: number; png: Buffer }>): Buffer {
  const headerSize = 6;
  const entrySize = 16;
  const directorySize = headerSize + entrySize * frames.length;
  const totalPayloadSize = frames.reduce((sum, frame) => sum + frame.png.length, 0);
  const buffer = Buffer.alloc(directorySize + totalPayloadSize);

  buffer.writeUInt16LE(0, 0);
  buffer.writeUInt16LE(1, 2);
  buffer.writeUInt16LE(frames.length, 4);

  let payloadOffset = directorySize;

  for (const [index, frame] of frames.entries()) {
    const entryOffset = headerSize + index * entrySize;
    const dimensionByte = frame.size >= 256 ? 0 : frame.size;

    buffer.writeUInt8(dimensionByte, entryOffset);
    buffer.writeUInt8(dimensionByte, entryOffset + 1);
    buffer.writeUInt8(0, entryOffset + 2);
    buffer.writeUInt8(0, entryOffset + 3);
    buffer.writeUInt16LE(1, entryOffset + 4);
    buffer.writeUInt16LE(32, entryOffset + 6);
    buffer.writeUInt32LE(frame.png.length, entryOffset + 8);
    buffer.writeUInt32LE(payloadOffset, entryOffset + 12);

    frame.png.copy(buffer, payloadOffset);
    payloadOffset += frame.png.length;
  }

  return buffer;
}

/** Map of generated favicon filenames to their rendered file buffers. */
export type FaviconFiles = {
  readonly "favicon.svg": Buffer;
  readonly "favicon.ico": Buffer;
  readonly "apple-touch-icon.png": Buffer;
  readonly "icon-192.png": Buffer;
  readonly "icon-512.png": Buffer;
  readonly "icon-maskable-512.png": Buffer;
};

/** Generate all SVG, multi-size ICO, Apple touch, and PWA favicon buffers in memory. */
export function renderFavicons(): FaviconFiles {
  const icoFrames = ICO_SIZES.map((size) => ({ size, png: renderPng(size, true) }));

  return {
    "favicon.svg": Buffer.from(renderFaviconSvg(), "utf8"),
    "favicon.ico": encodeIco(icoFrames),
    "apple-touch-icon.png": renderPng(180, false),
    "icon-192.png": renderPng(192, true),
    "icon-512.png": renderPng(512, true),
    "icon-maskable-512.png": renderPng(512, false),
  };
}

async function writeFavicons(): Promise<void> {
  const files = renderFavicons();
  const targets = [path.join(repoRoot, "public"), path.join(siteRoot, "public")];

  for (const directory of targets) {
    await mkdir(directory, { recursive: true });

    for (const [name, content] of Object.entries(files)) {
      await writeFile(path.join(directory, name), content);
    }
  }
}

const entry = process.argv[1];

if (entry !== undefined && path.resolve(entry) === import.meta.filename) {
  await writeFavicons();
}
