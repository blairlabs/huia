import { ConvexError } from "convex/values";

// Matches the `#rrggbb` form emitted by the native colour input. We normalise to
// lowercase so persisted values are consistent and safe to interpolate into the
// rendered badge/branding styles.
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: string): string {
  if (!HEX_COLOR.test(value)) {
    throw new ConvexError("Colour must be a #rrggbb hex value");
  }
  return value.toLowerCase();
}
