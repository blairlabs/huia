import { ConvexError } from "convex/values";

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

export function normalizeHexColor(value: string): string {
  if (!isValidHexColor(value)) {
    throw new ConvexError("Colour must be a #rrggbb hex value");
  }

  return value.toLowerCase();
}
