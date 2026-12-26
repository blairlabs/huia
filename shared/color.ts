import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { ACCENT_DARK_FOREGROUND, ACCENT_LIGHT_FOREGROUND } from "@/shared/design-colors";

/** sRGB channels on the 0–255 scale. */
export type Rgb = { r: number; g: number; b: number };

/** Matches a hash followed by six hex digits, in either case and without an alpha channel. */
// eslint-disable-next-line regexp/use-ignore-case -- JSON Schema drops regex flags, so MCP agents would see a lowercase-only pattern.
export const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/** Checks for a full `#rrggbb` colour without trimming or expanding shorthand. */
export function isValidHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

/** Failure returned when a colour is not a full `#rrggbb` hex value. */
export class InvalidHexColorError extends Data.TaggedError("InvalidHexColorError")<{
  readonly operation: "normalizeHexColor";
  readonly reason: "NotSixDigitHex";
  readonly value: string;
  readonly message: string;
}> {}

/**
 * Lowercases a full `#rrggbb` colour without trimming or expanding shorthand.
 *
 * @returns The lowercased colour, or `InvalidHexColorError` when `value` is not a full `#rrggbb` hex value.
 */
export function normalizeHexColor(value: string): Result.Result<string, InvalidHexColorError> {
  if (!isValidHexColor(value)) {
    return Result.fail(
      new InvalidHexColorError({
        operation: "normalizeHexColor",
        reason: "NotSixDigitHex",
        value,
        message: "Colour must be a #rrggbb hex value. Enter # followed by six hex digits.",
      }),
    );
  }

  return Result.succeed(value.toLowerCase());
}

/** Decodes a `#rrggbb` colour to 0–255 sRGB channels without validating the input. */
export function hexToRgb(hex: string): Rgb {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

/** Converts an sRGB channel on the 0–1 scale to linear light on the same scale. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Computes WCAG relative luminance on the 0–1 scale from a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);

  return (
    0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255)
  );
}

/** Computes the WCAG contrast ratio between two `#rrggbb` colours, regardless of their order. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);

  return (lighter + 0.05) / (darker + 0.05);
}

/** Picks the higher-contrast preset foreground for an accent, preferring dark on ties. */
export function accentForeground(accentColor: string): string {
  const dark = ACCENT_DARK_FOREGROUND;
  const light = ACCENT_LIGHT_FOREGROUND;

  return contrastRatio(accentColor, dark) >= contrastRatio(accentColor, light) ? dark : light;
}
