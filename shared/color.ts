import { ConvexError } from "convex/values";
import { ACCENT_DARK_FOREGROUND, ACCENT_LIGHT_FOREGROUND } from "@/shared/design-colors";

export type Rgb = { r: number; g: number; b: number };

// eslint-disable-next-line regexp/use-ignore-case -- JSON Schema drops regex flags, so MCP agents would see a lowercase-only pattern.
export const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

export function normalizeHexColor(value: string): string {
  if (!isValidHexColor(value)) {
    throw new ConvexError("Colour must be a #rrggbb hex value");
  }

  return value.toLowerCase();
}

export function hexToRgb(hex: string): Rgb {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);

  return (
    0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255)
  );
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);

  return (lighter + 0.05) / (darker + 0.05);
}

export function accentForeground(accentColor: string): string {
  const dark = ACCENT_DARK_FOREGROUND;
  const light = ACCENT_LIGHT_FOREGROUND;

  return contrastRatio(accentColor, dark) >= contrastRatio(accentColor, light) ? dark : light;
}
