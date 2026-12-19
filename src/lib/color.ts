import { hexToRgb, srgbToLinear } from "@/shared/color";
import type { Rgb } from "@/shared/color";

/** Perceptual OKLCH colour with lightness `l` (0–1), chroma `c`, and hue `h` in degrees (0–360). */
export type Oklch = { l: number; c: number; h: number };

/** HSV colour with hue `h` (0–360) and saturation `s` and value `v` on the 0–100 scale. */
export type Hsv = { h: number; s: number; v: number };

/** HSL colour with hue `h` (0–360) and saturation `s` and lightness `l` on the 0–100 scale. */
export type Hsl = { h: number; s: number; l: number };

const HEX_6_BODY = /^[0-9a-f]{6}$/i;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function normalizeHue(hue: number): number {
  return ((hue % 360) + 360) % 360;
}

function byteToHex(value: number): string {
  return clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");
}

function rgbHue(r: number, g: number, b: number, max: number, delta: number): number {
  if (delta === 0) return 0;

  let hue: number;

  if (max === r) {
    hue = 60 * (((g - b) / delta) % 6);
  } else if (max === g) {
    hue = 60 * ((b - r) / delta + 2);
  } else {
    hue = 60 * ((r - g) / delta + 4);
  }

  return hue < 0 ? hue + 360 : hue;
}

function hueSectorToRgb(hue: number, chroma: number, secondary: number, match: number): Rgb {
  const h = normalizeHue(hue);
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = chroma;
    g = secondary;
  } else if (h < 120) {
    r = secondary;
    g = chroma;
  } else if (h < 180) {
    g = chroma;
    b = secondary;
  } else if (h < 240) {
    g = secondary;
    b = chroma;
  } else if (h < 300) {
    r = secondary;
    b = chroma;
  } else {
    r = chroma;
    b = secondary;
  }

  return {
    r: Math.round((r + match) * 255),
    g: Math.round((g + match) * 255),
    b: Math.round((b + match) * 255),
  };
}

/** Formats 0–255 `Rgb` channels as a lowercase `#rrggbb` hex string, clamping out-of-range values. */
export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`;
}

/** Converts a `#rrggbb` hex colour to `Hsv` without validating the hex input. */
export function hexToHsv(hex: string): Hsv {
  const { r, g, b } = hexToRgb(hex);
  const rn = clamp01(r / 255);
  const gn = clamp01(g / 255);
  const bn = clamp01(b / 255);
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  return {
    h: rgbHue(rn, gn, bn, max, delta),
    s: max === 0 ? 0 : (delta / max) * 100,
    v: max * 100,
  };
}

/** Converts `Hsv` (wrapping hue and clamping `s`/`v` to 0–100) to a lowercase `#rrggbb` hex string. */
export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = normalizeHue(h);
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const chroma = vn * sn;
  const secondary = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const match = vn - chroma;

  return rgbToHex(hueSectorToRgb(hue, chroma, secondary, match));
}

/** Converts a `#rrggbb` hex colour to `Hsl` without validating the hex input. */
export function hexToHsl(hex: string): Hsl {
  const { r, g, b } = hexToRgb(hex);
  const rn = clamp01(r / 255);
  const gn = clamp01(g / 255);
  const bn = clamp01(b / 255);
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));

  return {
    h: rgbHue(rn, gn, bn, max, delta),
    s: saturation * 100,
    l: lightness * 100,
  };
}

/** Converts `Hsl` (wrapping hue and clamping `s`/`l` to 0–100) to a lowercase `#rrggbb` hex string. */
export function hslToHex({ h, s, l }: Hsl): string {
  const hue = normalizeHue(h);
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const chroma = (1 - Math.abs(2 * ln - 1)) * sn;
  const secondary = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const match = ln - chroma / 2;

  return rgbToHex(hueSectorToRgb(hue, chroma, secondary, match));
}

/** Updates `Hsv` state from a hex colour while preserving `previous.h` when saturation or value hits zero. */
export function syncHsvFromColor(hex: string, previous: Hsv): Hsv {
  const next = hexToHsv(hex);

  if (next.s === 0 || next.v === 0) {
    return { ...next, h: previous.h };
  }

  return next;
}

/** Updates `Hsl` state from a hex colour while preserving `previous.h` at zero saturation and `previous.s` at 0% or 100% lightness. */
export function syncHslFromColor(hex: string, previous: Hsl): Hsl {
  const next = hexToHsl(hex);
  const h = next.s === 0 ? previous.h : next.h;
  const s = next.l === 0 || next.l === 100 ? previous.s : next.s;

  return { h, s, l: next.l };
}

/** Trims `input` and accepts 6-digit hex with or without `#`, returning lowercase `#rrggbb` or `undefined`. */
export function parseHexColor(input: string): string | undefined {
  const trimmed = input.trim();
  const body = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;

  if (HEX_6_BODY.test(body)) {
    return `#${body.toLowerCase()}`;
  }

  return undefined;
}

function linearToSrgb(value: number): number {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

  return Math.round(clamp01(c) * 255);
}

/** Converts a `#rrggbb` hex colour to `Oklch` without validating the hex input. */
export function hexToOklch(hex: string): Oklch {
  const { r, g, b } = hexToRgb(hex);

  return rgbToOklch([r / 255, g / 255, b / 255]);
}

/** Converts normalised sRGB `[r, g, b]` channels on the 0–1 scale to `Oklch` with hue in 0–360 degrees. */
export function rgbToOklch([r, g, b]: readonly [number, number, number]): Oklch {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const c = Math.hypot(a, bb);
  let h = (Math.atan2(bb, a) * 180) / Math.PI;

  if (h < 0) h += 360;

  return { l: L, c, h };
}

function oklchToLinearRgb({ l, c, h }: Oklch): [number, number, number] {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const bb = c * Math.sin(hr);

  const l_ = (l + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * bb) ** 3;

  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** Converts an `Oklch` colour to a lowercase `#rrggbb` hex string by clamping channels to the sRGB gamut. */
export function oklchToHex(color: Oklch): string {
  const [lr, lg, lb] = oklchToLinearRgb(color);

  return `#${linearToHex(lr)}${linearToHex(lg)}${linearToHex(lb)}`;
}

function inSrgbGamut(color: Oklch): boolean {
  return oklchToLinearRgb(color).every((channel) => channel >= 0 && channel <= 1);
}

/** Converts an `Oklch` colour to `[r, g, b]` on the 0–1 scale, binary-searching chroma to stay within the sRGB gamut. */
export function oklchToSrgb(color: Oklch): [number, number, number] {
  let low = 0;
  let high = color.c;

  for (let step = 0; step < 16; step++) {
    const mid = (low + high) / 2;

    if (inSrgbGamut({ ...color, c: mid })) low = mid;
    else high = mid;
  }

  const [r, g, b] = oklchToLinearRgb({ ...color, c: low });

  return [linearToSrgb(r) / 255, linearToSrgb(g) / 255, linearToSrgb(b) / 255];
}

function linearToHex(value: number): string {
  return linearToSrgb(value).toString(16).padStart(2, "0");
}
