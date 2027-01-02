import type { Infer } from "convex/values";
import type { emailBrandValidator } from "@/convex/lib/emailBrand";
import { cutText } from "@/shared/cut-text";
import { HEX_COLOR } from "@/shared/color";

const DEFAULT_ACCENT_COLOR = 0x5865f2;

/** Organisation branding shared by Notification channels, with only the name required. */
export type NotificationBrand = Infer<typeof emailBrandValidator>;

/** Truncates to a positive integer limit in UTF-16 code units, including the ellipsis. */
export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;

  return `${cutText(value, maxLength - 1)}…`;
}

/** Replaces ASCII control characters with spaces and trims leading and trailing whitespace. */
export function clean(value: string): string {
  let cleaned = "";

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    cleaned += code < 32 || code === 127 ? " " : character;
  }

  return cleaned.trim();
}

/** Replaces ASCII control characters and trims before truncating Notification text to the channel limit. */
export function safeText(value: string, maxLength: number): string {
  return truncate(clean(value), maxLength);
}

/** Converts a `#rrggbb` accent colour to Discord's RGB integer, defaulting to blurple if missing or invalid. */
export function accentColorToInt(accent?: string | null): number {
  if (!accent || !HEX_COLOR.test(accent)) return DEFAULT_ACCENT_COLOR;

  return Number.parseInt(accent.slice(1), 16);
}
