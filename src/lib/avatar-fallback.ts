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

function gamma(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

function oklchToRgb(L: number, C: number, H: number): [number, number, number] {
  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const R = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const G = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const B = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return [
    Math.round(Math.max(0, Math.min(1, gamma(R))) * 255),
    Math.round(Math.max(0, Math.min(1, gamma(G))) * 255),
    Math.round(Math.max(0, Math.min(1, gamma(B))) * 255),
  ];
}

function getColors(hash: [number, number]): [[number, number, number], [number, number, number]] {
  const hue = deriveHue(hash);

  return [oklchToRgb(0.8, 0.18, hue), oklchToRgb(0.45, 0.18, hue)];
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
  const p: number[] = [];

  for (let i = 0; i < 8; i++) p.push(rng());

  return {
    S: hash[0] / 4294967296,
    H: deriveHue(hash) / 360,
    P: [p[0], p[1], p[2], p[3]],
    Q: [p[4], p[5], p[6], p[7]],
    C1: [c1[0] / 255, c1[1] / 255, c1[2] / 255],
    C2: [c2[0] / 255, c2[1] / 255, c2[2] / 255],
  };
}
