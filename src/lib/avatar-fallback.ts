import { oklchToHex } from "@/lib/color";
import { hexToRgb } from "@/shared/color";
import type { Rgb } from "@/shared/color";

/** Returns the deterministic seed string used to render a person's fallback avatar. */
export function personAvatarSeed(person: { _id: string }): string {
  return person._id;
}

function hashString(str: string): [number, number] {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  return [h1 >>> 0, h2 >>> 0];
}

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deriveHue(hash: [number, number]): number {
  const bytes: number[] = [];

  for (let i = 0; i < 4; i++) {
    bytes.push((hash[0] >> (i * 8)) & 0xff, (hash[1] >> (i * 8)) & 0xff);
  }

  return bytes.reduce((a, b) => a + b, 0) % 360;
}

function getColors(hash: [number, number]): [Rgb, Rgb] {
  const hue = deriveHue(hash);

  return [
    hexToRgb(oklchToHex({ l: 0.8, c: 0.18, h: hue })),
    hexToRgb(oklchToHex({ l: 0.45, c: 0.18, h: hue })),
  ];
}

/** Shader uniforms (`S`, `H`, `P`, `Q`, and sRGB colours `C1`, `C2` normalised to 0–1) for a generative fallback avatar. */
export interface Uniforms {
  S: number;
  H: number;
  P: [number, number, number, number];
  Q: [number, number, number, number];
  C1: [number, number, number];
  C2: [number, number, number];
}

/** Derives deterministic shader uniforms and a two-tone OKLCH colour pair from a seed string. */
export function computeUniforms(name: string): Uniforms {
  const hash = hashString(name);
  const rng = mulberry32(hash[0]);
  const [c1, c2] = getColors(hash);

  return {
    S: hash[0] / 4294967296,
    H: deriveHue(hash) / 360,
    P: [rng(), rng(), rng(), rng()],
    Q: [rng(), rng(), rng(), rng()],
    C1: [c1.r / 255, c1.g / 255, c1.b / 255],
    C2: [c2.r / 255, c2.g / 255, c2.b / 255],
  };
}
