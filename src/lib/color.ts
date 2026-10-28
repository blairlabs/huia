// Matches the `#rrggbb` form emitted by the native colour input. Keep in sync
// with `HEX_COLOR` in convex/lib/color.ts.
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export type Oklch = { l: number; c: number; h: number };

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function srgbChannel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

// Relative luminance per WCAG, used to choose a readable foreground colour for
// text sitting on top of the accent and to compute contrast ratios.
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

// WCAG contrast ratio between two `#rrggbb` colours (1..21).
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

// Pick the readable foreground with the stronger WCAG contrast against the
// accent. Falls back to white for any value that isn't a parseable `#rrggbb` hex.
export function accentForeground(accentColor: string): string {
  const dark = "#18181b";
  const light = "#ffffff";
  return contrastRatio(accentColor, dark) >= contrastRatio(accentColor, light) ? dark : light;
}

function srgbToLinear(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value: number): number {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(clamp01(c) * 255);
}

// sRGB hex → OKLCH. Conversion matrices per Björn Ottosson's OKLab spec.
export function hexToOklch(hex: string): Oklch {
  const { r, g, b } = hexToRgb(hex);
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

// OKLCH → sRGB hex, clipped back into gamut on the way out.
export function oklchToHex({ l, c, h }: Oklch): string {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const bb = c * Math.sin(hr);

  const l_ = (l + 0.3963377774 * a + 0.2158037573 * bb) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * bb) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * bb) ** 3;

  const lr = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_;
  const lg = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_;
  const lb = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_;

  return `#${linearToHex(lr)}${linearToHex(lg)}${linearToHex(lb)}`;
}

function linearToHex(value: number): string {
  return linearToSrgb(value).toString(16).padStart(2, "0");
}

// Lift the accent's lightness so it stays visible on the dark-mode background,
// keeping hue and chroma. Light accents are already bright enough and pass
// through unchanged.
export function deriveDarkAccent(hex: string): string {
  const { l, c, h } = hexToOklch(hex);
  return oklchToHex({ l: Math.max(l, 0.62), c, h });
}
